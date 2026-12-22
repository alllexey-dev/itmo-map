package importer_test

import (
	"archive/zip"
	"database/sql"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alllexey-dev/itmo-map/internal/importer"
	"github.com/alllexey-dev/itmo-map/internal/plan"
	"github.com/paulmach/orb"
	"github.com/paulmach/orb/encoding/mvt"
	"github.com/paulmach/orb/geojson"
)

const transitions = `{"features":[
 {"geometry":{"type":"Point","coordinates":[0.0007,39.19778,2]},"properties":{"id":0,"area_id":7,"transitions":[{"id":1,"distance":4.5,"weight":5,"type":"straight"}]}},
 {"geometry":{"type":"Point","coordinates":[0.0008,39.19778,2]},"properties":{"id":1,"area_id":7,"access":"private","outdoor":true,"transitions":[]}}
]}`

var meta = plan.Building{ID: "test", Source: "12345", Name: "Synthetic", Lat: 39.19778, Lon: .001}

func feature(g orb.Geometry, id string) *geojson.Feature {
	f := geojson.NewFeature(g)
	f.Properties["level"] = "2"
	if id != "" {
		f.Properties["id"] = id
		f.Properties["ref"] = "A"
		f.Properties["class"] = "room"
		f.Properties["name:ru"] = "Test"
	}
	return f
}

func tile(t *testing.T, col int, gz bool) []byte {
	t.Helper()
	left, right := 1200., 4224.
	if col == 1 {
		left, right = -128, 2700
	}
	rect := func(y float64) orb.Polygon {
		return orb.Polygon{{{left, y}, {right, y}, {right, y + 800}, {left, y + 800}, {left, y}}}
	}
	areas := []*geojson.Feature{feature(rect(1200), "7")}
	if col == 0 {
		for _, x := range []float64{100, 800} {
			areas = append(areas, feature(orb.Polygon{{{x, 100}, {x + 700, 100}, {x + 700, 800}, {x, 800}, {x, 100}}}, ""))
		}
	}
	layers := mvt.Layers{
		{Name: "area", Extent: 4096, Version: 2, Features: areas},
		{Name: "walls", Extent: 4096, Version: 2, Features: []*geojson.Feature{feature(rect(2600), "")}},
	}
	marshal := mvt.Marshal
	if gz {
		marshal = mvt.MarshalGzipped
	}
	data, err := marshal(layers)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func tree(t *testing.T, graph string, columns int) string {
	t.Helper()
	dir := t.TempDir()
	write := func(name string, data []byte) {
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("buildings.json", []byte(`{"buildings":[{"building_id":12345,"center":[39.19778,0.001],"name":"Synthetic"}]}`))
	write("graph/12345.json", []byte(graph))
	for i := range columns {
		write(fmt.Sprintf("tiles/12345/18/%d/100000.pbf", 131072+i), tile(t, i, false))
	}
	return dir
}

func archive(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "tiles.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec("CREATE TABLE tiles(zoom_level INT,tile_column INT,tile_row INT,tile_data BLOB)"); err != nil {
		t.Fatal(err)
	}
	for i := range 2 {
		if _, err = db.Exec("INSERT INTO tiles VALUES(18,?,?,?)", 131072+i, (1<<18)-1-100000, tile(t, i, true)); err != nil {
			t.Fatal(err)
		}
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	tiles, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	f, err := os.Create(filepath.Join(dir, "12345.zip"))
	if err != nil {
		t.Fatal(err)
	}
	out := zip.NewWriter(f)
	for name, data := range map[string][]byte{"12345.mbtiles": tiles, "transition.json": []byte(transitions)} {
		w, err := out.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = w.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	if err = out.Close(); err != nil {
		t.Fatal(err)
	}
	if err = f.Close(); err != nil {
		t.Fatal(err)
	}
	return f.Name()
}

func TestReadStitchesAcrossBufferedSeams(t *testing.T) {
	b, err := importer.Read(tree(t, transitions, 2), plan.Building{ID: meta.ID, Source: meta.Source})
	if err != nil {
		t.Fatal(err)
	}
	if errors := plan.Validate(b).Errors; len(errors) > 0 {
		t.Fatal(errors)
	}
	if len(b.Objects) != 7 || len(b.Nodes) != 2 || len(b.Edges) != 1 {
		t.Fatalf("expected three rooms, four wall edges and directed graph: %+v", b)
	}
	if b.Nodes[0].Object == "" || !b.Nodes[1].Private || b.Edges[0].StepFree || b.Edges[0].Kind != "yard" || b.Edges[0].Weight != 5 {
		t.Fatal("lost access or graph semantics")
	}
	// The browser joins the edges of a wall back into its outline, so they
	// have to follow each other and to end exactly where the next one starts.
	var edges []plan.Object
	for _, o := range b.Objects {
		if o.Kind == "wall" {
			edges = append(edges, o)
		}
	}
	for i, o := range edges {
		if next := edges[(i+1)%len(edges)]; len(o.Polygon) != 2 || o.Polygon[1] != next.Polygon[0] || o.W != 0 || o.H != 0 {
			t.Fatalf("wall edge %d does not lead to the next one: %+v %+v", i, o, next)
		}
	}
	var named, anonymous bool
	for _, o := range b.Objects {
		if o.Kind != "room" {
			continue
		}
		if o.Source == "" {
			anonymous = o.ID != "" && len(o.Polygon) == 4
			continue
		}
		lo, hi := math.Inf(1), math.Inf(-1)
		for _, p := range o.Polygon {
			lo, hi = min(lo, p.X), max(hi, p.X)
		}
		named = o.Name == "A" && o.Props["title"] == "Test" && b.Nodes[0].Object == o.ID && len(o.Polygon) == 4 && hi-lo > 150
	}
	if !named || !anonymous {
		t.Fatalf("split or missing area: %+v", b.Objects)
	}
	fromZip, err := importer.Read(archive(t), meta)
	if err != nil {
		t.Fatal(err)
	}
	if importer.Fingerprint(b) == "" || importer.Fingerprint(b) != importer.Fingerprint(fromZip) {
		t.Fatal("different quarantine key for identical normalized snapshots")
	}
	draft, _, conflicts, err := importer.Merge(b, b, fromZip, nil)
	if err != nil || len(conflicts) > 0 || len(draft.Objects) != len(b.Objects) {
		t.Fatalf("XYZ/TMS mismatch: %v %+v", err, conflicts)
	}
}

func TestReadRefusesPartialSnapshots(t *testing.T) {
	for _, test := range []struct {
		name, graph string
		count       int
	}{
		{"missing neighbor", transitions, 1},
		{"dangling edge", strings.Replace(transitions, `"id":1`, `"id":2`, 1), 2},
		{"empty graph", `{}`, 2},
	} {
		t.Run(test.name, func(t *testing.T) {
			b, err := importer.Read(tree(t, test.graph, test.count), meta)
			if err == nil || len(b.Objects) > 0 {
				t.Fatal("accepted partial snapshot")
			}
		})
	}
}
