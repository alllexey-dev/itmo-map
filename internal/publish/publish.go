// Package publish projects a complete set of approved revisions onto a dedicated static root.
package publish

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"github.com/alllexey-dev/itmo-map/internal/plan"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

type Snapshot struct {
	Plan     plan.Building
	Revision int
}
type File struct {
	File   string `json:"file"`
	SHA256 string `json:"sha256"`
	Bytes  int    `json:"bytes"`
}
type Entry struct {
	ID       string          `json:"id"`
	Name     string          `json:"name"`
	Revision int             `json:"revision"`
	Lat      float64         `json:"lat"`
	Lon      float64         `json:"lon"`
	Bearing  float64         `json:"bearing"`
	Files    map[string]File `json:"files"`
}
type Manifest struct {
	Schema    int      `json:"schema"`
	Buildings []Entry  `json:"buildings"`
	Withdrawn []string `json:"withdrawn"`
}

func atomic(name string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(name), ".pending-")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err = tmp.Write(data); err == nil {
		err = tmp.Chmod(0644)
	}
	if err == nil {
		err = tmp.Sync()
	}
	if e := tmp.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(tmp.Name(), name)
}

func asset(dir string, value any) (File, error) {
	raw, err := json.Marshal(value)
	if err != nil {
		return File{}, err
	}
	hash := fmt.Sprintf("%x", sha256.Sum256(raw))
	f := File{"files/" + hash + ".json", hash, len(raw)}
	name := filepath.Join(dir, f.File)
	if old, e := os.ReadFile(name); e == nil && sha256.Sum256(old) == sha256.Sum256(raw) {
		return f, nil
	}
	return f, atomic(name, raw)
}

func properties(o plan.Object, k plan.Kind) map[string]string {
	props := map[string]string{}
	keys := []string{"class", "subclass", "title", "name:en", "aliases", "side", "connects", "visibleFrom", "visibleUntil", "checkedAt"}
	for _, f := range k.Fields {
		keys = append(keys, strings.SplitN(f, ":", 2)[0])
	}
	for _, key := range keys {
		switch strings.ToLower(key) {
		case "owner_fio", "owner_isu", "phone", "contact_phone", "token", "password", "comment", "author", "editor", "__proto__", "constructor":
			continue
		}
		if v := o.Props[key]; v != "" {
			props[key] = v
		}
	}
	return props
}

func materialize(dir string, s Snapshot) (Entry, error) {
	b := s.Plan
	entry := Entry{b.ID, b.Name, s.Revision, b.Lat, b.Lon, b.Bearing, map[string]File{}}
	base, objects := []plan.Object{}, []plan.Object{}
	search := map[string][]string{}
	for _, o := range b.Objects {
		o.Props = properties(o, b.Types[o.Kind])
		o.Anchor = nil
		switch o.Kind {
		case "wall", "room", "corridor", "door":
			base = append(base, o)
		default:
			objects = append(objects, o)
		}
		if o.Name != "" || o.Props["title"] != "" {
			search[o.ID] = append([]string{o.Name, o.Props["title"], o.Props["aliases"]}, b.Types[o.Kind].Aliases...)
		}
	}
	parts := map[string]any{"plan": base, "objects": objects, "types": b.Types, "graph": map[string]any{"nodes": b.Nodes, "edges": b.Edges}, "search": search}
	for key, v := range parts {
		f, e := asset(dir, v)
		if e != nil {
			return Entry{}, e
		}
		entry.Files[key] = f
	}
	return entry, nil
}

// Write is serialized by the caller. Old blobs survive routine swaps for in-flight
// readers. A withdrawal forces pruning even of previously retained revisions.
func Write(dir string, buildings []Snapshot, withdrawn []string, prune bool) error {
	if err := os.MkdirAll(filepath.Join(dir, "files"), 0755); err != nil {
		return err
	}
	m := Manifest{Schema: 2, Buildings: []Entry{}, Withdrawn: append([]string{}, withdrawn...)}
	sort.Strings(m.Withdrawn)
	live := map[string]bool{}
	for _, s := range buildings {
		entry, e := materialize(dir, s)
		if e != nil {
			return e
		}
		m.Buildings = append(m.Buildings, entry)
		for _, f := range entry.Files {
			live[filepath.Base(f.File)] = true
		}
	}
	sort.Slice(m.Buildings, func(i, j int) bool { return m.Buildings[i].ID < m.Buildings[j].ID })
	raw, err := json.Marshal(m)
	if err != nil {
		return err
	}
	if err = atomic(filepath.Join(dir, "manifest.json"), raw); err != nil {
		return err
	}
	if prune {
		files, e := os.ReadDir(filepath.Join(dir, "files"))
		if e != nil {
			return e
		}
		for _, f := range files {
			if !live[f.Name()] && len(f.Name()) == 69 && strings.HasSuffix(f.Name(), ".json") {
				if err = os.Remove(filepath.Join(dir, "files", f.Name())); err != nil {
					return err
				}
			}
		}
	}
	return nil
}
