package publish

import (
	"reflect"
	"testing"

	"github.com/alllexey-dev/itmo-map/internal/plan"
)

func side(id string, level int, points ...float64) plan.Object {
	o := plan.Object{ID: id, Kind: "wall", Level: level}
	for i := 0; i < len(points); i += 2 {
		o.Polygon = append(o.Polygon, plan.Point{X: points[i], Y: points[i+1]})
	}
	return o
}

func TestOutlines(t *testing.T) {
	line := side("line", 1, 0, 1, 1, 1)
	line.H = .2
	source := []plan.Object{
		side("a", 1, 0, 0, 1.00004, 0),
		side("b", 1, 1.00004, 0, 1, 1),
		side("c", 1, 1, 1, 0, 1),
		line,
		side("d", 1, 1, 1, 2, 2),
		side("other floor", 2, 2, 2, 3, 3),
		side("apart", 2, 5, 5, 6, 6),
	}
	var ids []string
	var sizes []int
	got := outlines(source)
	for _, o := range got {
		ids, sizes = append(ids, o.ID), append(sizes, len(o.Polygon))
	}
	if !reflect.DeepEqual(ids, []string{"a", "line", "d", "other floor", "apart"}) || !reflect.DeepEqual(sizes, []int{4, 2, 2, 2, 2}) {
		t.Fatalf("outlines %v %v", ids, sizes)
	}
	if got[0].Polygon[1] != (plan.Point{X: 1, Y: 0}) {
		t.Fatalf("rounding %v", got[0].Polygon)
	}
	if len(source[0].Polygon) != 2 || source[0].Polygon[1].X != 1.00004 {
		t.Fatal("the revision itself was changed")
	}
}

func TestGraph(t *testing.T) {
	b := plan.Building{
		Nodes: []plan.Node{{ID: "one", Object: "room"}, {ID: "two", Private: true}},
		Edges: []plan.Edge{{From: "two", To: "one", Distance: 3}, {From: "one", To: "gone"}},
	}
	g := graph(b)
	nodes, edges := g["nodes"].([]plan.Node), g["edges"].([]plan.Edge)
	if len(nodes) != 2 || nodes[0].ID != "0" || nodes[0].Object != "room" || nodes[1].ID != "1" || !nodes[1].Private {
		t.Fatalf("nodes %v", nodes)
	}
	if len(edges) != 1 || edges[0].From != "1" || edges[0].To != "0" || edges[0].Distance != 3 {
		t.Fatalf("edges %v", edges)
	}
	if b.Nodes[0].ID != "one" || b.Edges[0].From != "two" {
		t.Fatal("the revision itself was changed")
	}
}
