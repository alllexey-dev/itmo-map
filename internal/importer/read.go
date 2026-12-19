// Package importer reads permitted local ITMO campus snapshots. It does not
// fetch, publish or update a draft on its own.
package importer

import (
	"archive/zip"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"math"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/alllexey-dev/itmo-map/internal/plan"
	_ "modernc.org/sqlite"
)

const (
	maxArchive = 128 << 20
	maxTile    = 2 << 20
	maxGraph   = 16 << 20
	maxTiles   = 12000
)

// Read accepts a web/public tree or a ZIP with <source>.mbtiles and
// transition.json. For ZIPs supply the catalog center explicitly. On later
// imports supply the previous center so catalog changes don't shift the frame.
func Read(path string, meta plan.Building) (plan.Building, error) {
	var empty plan.Building
	id, err := strconv.ParseUint(meta.Source, 10, 64)
	if err != nil || meta.ID == "" || id == 0 {
		return empty, errors.New("expected internal ID and positive ITMO source ID")
	}
	info, err := os.Stat(path)
	if err != nil {
		return empty, err
	}
	b := plan.Building{ID: meta.ID, Source: meta.Source, Name: meta.Name, Lat: meta.Lat, Lon: meta.Lon, Bearing: meta.Bearing, Types: map[string]plan.Kind{}, Nodes: []plan.Node{}, Edges: []plan.Edge{}}
	t := newTiles()
	var graph []byte
	if info.IsDir() {
		graph, err = readTree(path, &b, t)
	} else if info.Mode().IsRegular() && info.Size() <= maxArchive {
		graph, err = readArchive(path, b.Source, t)
	} else {
		return empty, errors.New("expected a local tile tree or bounded ZIP")
	}
	if err != nil {
		return empty, err
	}
	if b.Name == "" || (b.Lat == 0 && b.Lon == 0) || !validCoords(b.Lon, b.Lat) {
		return empty, errors.New("expected building name and valid [lat,lon] catalog center")
	}
	if err = t.finish(&b); err != nil {
		return empty, err
	}
	if err = addGraph(&b, graph); err != nil {
		return empty, fmt.Errorf("transition graph: %w", err)
	}
	return b, nil
}

func limited(r io.Reader, n int64) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(r, n+1))
	if int64(len(data)) > n {
		return nil, errors.New("source exceeds size limit")
	}
	return data, err
}

func readFile(files fs.FS, name string, n int64) ([]byte, error) {
	f, err := files.Open(name)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return limited(f, n)
}

func catalog(files fs.FS, b *plan.Building) error {
	data, err := readFile(files, "buildings.json", 1<<20)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var c struct {
		Buildings []struct {
			Source  json.Number `json:"building_id"`
			Name    string
			Center  []float64
			Bearing float64
		}
	}
	if err := json.Unmarshal(data, &c); err != nil {
		return err
	}
	for _, item := range c.Buildings {
		if item.Source.String() != b.Source {
			continue
		}
		if len(item.Center) != 2 {
			return errors.New("missing building center")
		}
		if b.Name == "" {
			b.Name = item.Name
		}
		if b.Lat == 0 && b.Lon == 0 {
			b.Lat, b.Lon = item.Center[0], item.Center[1]
		}
		if b.Bearing == 0 {
			b.Bearing = item.Bearing
		}
		return nil
	}
	return errors.New("building not found in catalog")
}

func readTree(path string, b *plan.Building, t *tiles) ([]byte, error) {
	root, err := os.OpenRoot(path)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	files := root.FS()
	if err = catalog(files, b); err != nil {
		return nil, err
	}
	dir := "tiles/" + b.Source
	levels, err := fs.ReadDir(files, dir)
	if err != nil {
		return nil, err
	}
	for _, level := range levels {
		if z, err := strconv.Atoi(level.Name()); err == nil && level.IsDir() {
			t.zoom = max(t.zoom, z)
		}
	}
	dir += "/" + strconv.Itoa(t.zoom)
	columns, err := fs.ReadDir(files, dir)
	if err != nil {
		return nil, err
	}
	for _, col := range columns {
		if !col.IsDir() {
			continue
		}
		x, err := strconv.Atoi(col.Name())
		if err != nil {
			return nil, err
		}
		base := dir + "/" + col.Name()
		rows, err := fs.ReadDir(files, base)
		if err != nil {
			return nil, err
		}
		for _, row := range rows {
			name, isTile := strings.CutSuffix(row.Name(), ".pbf")
			if !isTile {
				continue
			}
			y, err := strconv.Atoi(name)
			if err != nil {
				return nil, err
			}
			data, err := readFile(files, base+"/"+row.Name(), maxTile)
			if err != nil {
				return nil, err
			}
			if err = t.add(x, y, data); err != nil {
				return nil, fmt.Errorf("tile %d/%d: %w", x, y, err)
			}
		}
	}
	return readFile(files, "graph/"+b.Source+".json", maxGraph)
}

func readArchive(path, source string, t *tiles) ([]byte, error) {
	z, err := zip.OpenReader(path)
	if err != nil {
		return nil, err
	}
	defer z.Close()
	if len(z.File) != 2 {
		return nil, errors.New("expected one MBTiles file and transition.json")
	}
	graph, err := readFile(z, "transition.json", maxGraph)
	if err != nil {
		return nil, err
	}
	src, err := z.Open(source + ".mbtiles")
	if err != nil {
		return nil, err
	}
	defer src.Close()
	f, err := os.CreateTemp("", "campus-*.mbtiles")
	if err != nil {
		return nil, err
	}
	defer os.Remove(f.Name())
	n, err := io.Copy(f, io.LimitReader(src, maxArchive+1))
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return nil, err
	}
	if n > maxArchive {
		return nil, errors.New("oversized MBTiles")
	}
	if err = readDB(f.Name(), t); err != nil {
		return nil, err
	}
	return graph, nil
}

func readDB(path string, t *tiles) error {
	uri := url.URL{Scheme: "file", Path: path, RawQuery: "mode=ro&immutable=1&_pragma=trusted_schema(0)"}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return err
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	if err = db.QueryRowContext(ctx, "SELECT max(zoom_level) FROM tiles").Scan(&t.zoom); err != nil {
		return err
	}
	if t.zoom < 16 || t.zoom > 24 {
		return errors.New("invalid MBTiles zoom")
	}
	rows, err := db.QueryContext(ctx, `SELECT tile_column, tile_row, substr(tile_data,1,?) FROM tiles
  WHERE zoom_level=? ORDER BY tile_column, tile_row DESC LIMIT ?`, maxTile+1, t.zoom, maxTiles+1)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var x, row int
		var data []byte
		if err := rows.Scan(&x, &row, &data); err != nil {
			return err
		}
		if err := t.add(x, (1<<t.zoom)-1-row, data); err != nil {
			return fmt.Errorf("TMS tile %d/%d: %w", x, row, err)
		}
	}
	return rows.Err()
}

func unpack(data []byte) ([]byte, error) {
	if len(data) > maxTile {
		return nil, errors.New("oversized tile")
	}
	if !bytes.HasPrefix(data, []byte{31, 139}) {
		return data, nil
	}
	r, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	defer r.Close()
	return limited(r, maxTile)
}

func validCoords(lon, lat float64) bool {
	return math.Abs(lon) <= 180 && math.Abs(lat) <= 85
}

// One equirectangular frame per building. Bearing only sets the camera.
func project(b *plan.Building, lon, lat float64) plan.Point {
	const perDegree = 6378137 * math.Pi / 180
	return plan.Point{X: round((lon - b.Lon) * perDegree * math.Cos(b.Lat*math.Pi/180)), Y: round((b.Lat - lat) * perDegree)}
}

func round(m float64) float64 { return math.Round(m*10000) / 10000 }

// Fingerprint identifies a parsed source snapshot for quarantine, not a
// published revision. Preserve feature order but erase fresh object UUIDs
// including references to them from graph nodes.
func Fingerprint(b plan.Building) string {
	ids := make(map[string]string, len(b.Objects))
	for i, o := range b.Objects {
		ids[o.ID] = strconv.Itoa(i + 1)
	}
	h := sha256.New()
	if err := json.NewEncoder(h).Encode(remap(b, ids)); err != nil {
		return ""
	}
	return fmt.Sprintf("%x", h.Sum(nil))
}
