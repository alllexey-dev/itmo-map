package importer_test

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"

	"github.com/alllexey-dev/itmo-map/internal/importer"
	"github.com/alllexey-dev/itmo-map/internal/plan"
)

func TestLocalTree(t *testing.T) {
	dir := os.Getenv("CAMPUS_IMPORT_TREE")
	source := os.Getenv("CAMPUS_IMPORT_ID")
	if dir == "" || source == "" {
		t.Skip("no local permitted snapshot")
	}
	b, err := importer.Read(dir, plan.Building{ID: "test", Source: source})
	if err != nil {
		t.Fatal(err)
	}
	if report := plan.Validate(b); len(report.Errors) > 0 {
		t.Error(len(report.Errors), report.Errors[0])
	}
	counts := map[string]int{}
	for _, o := range b.Objects {
		counts[o.Kind]++
		if o.Kind == "room" && len(o.Polygon) == 0 {
			counts["label"]++
		}
	}
	data, _ := json.Marshal(b)
	t.Log(counts, len(b.Nodes), len(b.Edges), len(data))
	next, err := importer.Read(dir, plan.Building{ID: "test", Source: source, Lat: b.Lat, Lon: b.Lon})
	if err != nil {
		t.Fatal(err)
	}
	if importer.Fingerprint(b) != importer.Fingerprint(next) {
		t.Fatal("repeat import changed fingerprint")
	}
	var base plan.Building
	if err = json.Unmarshal(data, &base); err != nil {
		t.Fatal(err)
	}
	draft, accepted, conflicts, err := importer.Merge(base, base, next, nil)
	if err != nil || len(conflicts) > 0 || !reflect.DeepEqual(draft, base) || !reflect.DeepEqual(accepted, base) {
		t.Fatal("repeat import changed document", err, len(conflicts), reflect.DeepEqual(draft, base), reflect.DeepEqual(accepted, base))
	}
}
