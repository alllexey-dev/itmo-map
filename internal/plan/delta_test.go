package plan

import (
	"encoding/json"
	"reflect"
	"testing"
)

func TestDelta(t *testing.T) {
	base := Building{ID: "b", Name: "old", Nodes: []Node{{ID: "n"}}, Edges: []Edge{{From: "n", To: "m", Kind: "walk"}, {From: "n", To: "m", Kind: "walk", Distance: 2}}}
	for _, id := range []string{"a", "b", "c", "d", "e"} {
		base.Objects = append(base.Objects, Object{ID: id, Kind: "desk", Props: map[string]string{"k": id}})
	}
	pick := func(ids ...int) (out []Object) {
		for _, i := range ids {
			out = append(out, base.Objects[i])
		}
		return
	}
	changed := base
	changed.Name = "new"
	changed.Objects = pick(0, 1, 2, 3, 4)
	changed.Objects[2].Name = "renamed"
	shuffled := base
	shuffled.Objects = append(pick(3, 4, 0), Object{ID: "new", Kind: "seat"})
	shuffled.Nodes = []Node{}
	for name, c := range map[string]struct {
		b    Building
		size int
	}{"same": {base, 1}, "changed": {changed, 3}, "shuffled": {shuffled, 3}} {
		d, e := Since(base, c.b)
		if e != nil {
			t.Fatal(e)
		}
		raw, e := json.Marshal(d)
		if e != nil {
			t.Fatal(e)
		}
		var read Delta
		if e = json.Unmarshal(raw, &read); e != nil {
			t.Fatal(e)
		}
		got, e := read.Apply(base)
		if e != nil || !reflect.DeepEqual(got, c.b) || len(read.Objects) != c.size {
			t.Fatalf("%s: %v %s", name, e, raw)
		}
	}
	// A whole building needs no other version of it.
	raw, _ := json.Marshal(base)
	var whole Delta
	if e := json.Unmarshal(raw, &whole); e != nil {
		t.Fatal(e)
	}
	if got, e := whole.Apply(Building{}); e != nil || !reflect.DeepEqual(got, base) {
		t.Fatalf("whole %v", e)
	}
	for _, bad := range []string{`[0,6]`, `[-1,1]`, `[5,1]`, `[0,0]`, `[1]`, `[1,9223372036854775807]`, `["a",1]`, `null`, `1`, `{"unknown":1}`} {
		d := Delta{Objects: []json.RawMessage{json.RawMessage(bad)}}
		if _, e := d.Apply(base); e != ErrDelta {
			t.Fatalf("%s: %v", bad, e)
		}
	}
	bomb := Delta{}
	for range maxItems {
		bomb.Objects = append(bomb.Objects, json.RawMessage(`[0,5]`))
	}
	if _, e := bomb.Apply(base); e != ErrDelta {
		t.Fatal("unbounded")
	}
}
