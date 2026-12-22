package plan

import (
	"bytes"
	"encoding/json"
	"errors"
	"reflect"
)

// Delta is a building written against another version of it. Each list holds [from, count] for a
// run of items taken from that version and an object for an item of its own, in the order of the
// building, so a draft with one edit is a few bytes. A list of objects only is a whole building.
type Delta struct {
	Building
	Objects []json.RawMessage `json:"objects"`
	Nodes   []json.RawMessage `json:"nodes"`
	Edges   []json.RawMessage `json:"edges"`
}

// ErrDelta says that a delta does not fit the version it is applied to.
var ErrDelta = errors.New("invalid delta")

// maxItems bounds what a few bytes of runs may grow into.
const maxItems = 1 << 18

func objectKey(o Object) string { return o.ID }
func nodeKey(n Node) string     { return n.ID }
func edgeKey(e Edge) string     { return e.From + "\x00" + e.To + "\x00" + e.Kind }

// Since writes b against base.
func Since(base, b Building) (Delta, error) {
	d := Delta{Building: b}
	var e error
	if d.Objects, e = since(base.Objects, b.Objects, objectKey); e != nil {
		return d, e
	}
	if d.Nodes, e = since(base.Nodes, b.Nodes, nodeKey); e != nil {
		return d, e
	}
	d.Edges, e = since(base.Edges, b.Edges, edgeKey)
	return d, e
}

// Apply restores the building. It never shares its lists with base.
func (d Delta) Apply(base Building) (Building, error) {
	b := d.Building
	var e error
	if b.Objects, e = apply(base.Objects, d.Objects); e != nil {
		return b, e
	}
	if b.Nodes, e = apply(base.Nodes, d.Nodes); e != nil {
		return b, e
	}
	b.Edges, e = apply(base.Edges, d.Edges)
	return b, e
}

func since[T any](base, list []T, key func(T) string) ([]json.RawMessage, error) {
	at := make(map[string]int, len(base))
	for i, v := range base {
		at[key(v)] = i
	}
	out := []json.RawMessage{}
	add := func(v any) error {
		raw, e := json.Marshal(v)
		out = append(out, raw)
		return e
	}
	for i := 0; i < len(list); {
		from, ok := at[key(list[i])]
		n := 0
		for ok && i+n < len(list) && from+n < len(base) && reflect.DeepEqual(base[from+n], list[i+n]) {
			n++
		}
		var e error
		if n > 0 {
			e = add([2]int{from, n})
			i += n
		} else {
			e = add(list[i])
			i++
		}
		if e != nil {
			return nil, e
		}
	}
	return out, nil
}

func apply[T any](base []T, items []json.RawMessage) ([]T, error) {
	out := make([]T, 0, max(len(base), len(items)))
	for _, raw := range items {
		if len(raw) > 0 && raw[0] == '[' {
			var run []int
			if json.Unmarshal(raw, &run) != nil || len(run) != 2 {
				return nil, ErrDelta
			}
			from, n := run[0], run[1]
			if from < 0 || n < 1 || from > len(base) || n > len(base)-from || len(out)+n > maxItems {
				return nil, ErrDelta
			}
			out = append(out, base[from:from+n]...)
			continue
		}
		var v T
		d := json.NewDecoder(bytes.NewReader(raw))
		d.DisallowUnknownFields()
		if len(raw) == 0 || raw[0] != '{' || d.Decode(&v) != nil {
			return nil, ErrDelta
		}
		out = append(out, v)
	}
	return out, nil
}
