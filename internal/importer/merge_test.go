package importer_test

import (
	"reflect"
	"slices"
	"testing"

	"github.com/alllexey-dev/itmo-map/internal/importer"
	"github.com/alllexey-dev/itmo-map/internal/plan"
)

func room(id, name string, x, z float64) plan.Object {
	return plan.Object{ID: id, Level: 2, Kind: "room", Point: plan.Point{X: (x + z) / 2, Y: 2}, Name: name,
		Polygon: []plan.Point{{X: x}, {X: z}, {X: z, Y: 4}, {X: x, Y: 4}}}
}

func building(objects ...plan.Object) plan.Building {
	return plan.Building{ID: "test", Name: "Synthetic", Objects: objects}
}

func TestMergeRetainsPrivateEditsAndRetriesConflicts(t *testing.T) {
	base := building(room("a", "A", 0, 6), room("b", "B", 6, 10))
	base.Objects[0].Props = map[string]string{"title": "initial"}
	local := building(room("a", "A", 0, 6), room("b", "custom", 6, 10), plan.Object{ID: "authored", Kind: "desk", Level: 2, Room: "a"})
	local.Objects[0].Props = map[string]string{"title": "local", "comments": "test"}
	local.Templates = map[string]plan.Template{"basic": {Version: 3}}
	next := building(room("new", "Renamed", 0, 6), room("other", "Changed", 6, 10))
	next.Objects[0].Props = map[string]string{"title": "remote", "subclass": "new"}
	next.Nodes = []plan.Node{{ID: "node", Level: 2, Object: "new"}}
	for range 2 {
		draft, accepted, c, err := importer.Merge(base, local, next, nil)
		if err != nil {
			t.Fatal(err)
		}
		if len(c) != 2 || c[0].Field != "props.title" || c[1].Field != "name" {
			t.Fatalf("expected two field conflicts: %+v", c)
		}
		a := draft.Objects[0]
		if a.Name != "Renamed" || a.ID != "a" || a.Props["aliases"] != "A" || a.Props["title"] != "local" || a.Props["subclass"] != "new" || a.Props["comments"] != "test" {
			t.Fatalf("wrong field merge: %+v", a)
		}
		if draft.Objects[1].Name != "custom" || len(draft.Objects) != 3 || draft.Templates["basic"].Version != 3 || draft.Nodes[0].Object != "a" {
			t.Fatal("lost draft, template or node reference")
		}
		if accepted.Objects[0].Props["title"] != "initial" || accepted.Objects[0].Props["comments"] != "" || len(accepted.Objects) != 2 {
			t.Fatal("advanced unresolved source or included custom data")
		}
		base, local = accepted, draft
	}
}

func TestMergeSplitHoldsOriginalWithoutReassigningSeat(t *testing.T) {
	old := room("old", "A", 0, 8)
	old.Source = "123"
	seat := plan.Object{ID: "seat", Kind: "seat", Room: old.ID, Level: 2, Booking: &plan.Booking{Category: 15, Target: 56, Confirmed: true}}
	left, right := room("left", "A", 0, 4), room("right", "B", 4, 8)
	left.Source = old.Source
	draft, source, c, err := importer.Merge(building(old), building(old, seat), building(left, right), nil)
	if err != nil || len(c) != 1 || c[0].Field != "identity" {
		t.Fatalf("split not held: %v %+v", err, c)
	}
	if !reflect.DeepEqual(draft, building(old, seat)) || !reflect.DeepEqual(source, building(old)) {
		t.Fatal("split silently reassigned a binding")
	}
}

func TestMergeMovesRigidChildrenButHoldsLostAnchor(t *testing.T) {
	wall := func(id string, offset float64) plan.Object {
		return plan.Object{ID: id, Kind: "wall", Level: 2, Point: plan.Point{X: 2, Y: offset}, Polygon: []plan.Point{{Y: offset}, {X: 4, Y: offset}}}
	}
	old := wall("wall", 0)
	door := plan.Object{ID: "door", Kind: "door", Level: 2, Anchor: &plan.Anchor{ID: old.ID, Kind: "wall", X: 1}, Point: plan.Point{X: 1}}
	b := building(old, door)
	moved, source, c, err := importer.Merge(building(old), b, building(wall("anonymous", .75)), nil)
	if err != nil || len(c) > 0 || moved.Objects[1].Y != .75 || moved.Objects[0].ID != "wall" || b.Objects[1].Y != 0 {
		t.Fatalf("wall move: %v %+v", err, c)
	}
	draft, _, c, err := importer.Merge(source, moved, building(room("new", "A", 2, 4)), nil)
	if err != nil || !slices.ContainsFunc(c, func(c importer.Conflict) bool { return c.ID == "door" && c.Field == "anchor" }) || draft.Objects[1].Y != .75 {
		t.Fatalf("lost anchor not raised: %v %+v", err, c)
	}
}

func TestMergeUsesNarrowestReviewModeAndKeepsLocalGraph(t *testing.T) {
	old := building(room("a", "A", 0, 4), room("b", "B", 4, 8), room("c", "C", 8, 12))
	next := building(room("na", "1", 0, 4), room("nb", "2", 4, 8), room("nc", "3", 8, 12))
	local := old
	local.Edges = []plan.Edge{{Kind: "walk", Until: "2032-01-02T03:04:05Z"}}
	next.Edges = []plan.Edge{{Kind: "stairs"}}
	draft, _, c, err := importer.Merge(old, local, next, map[string]string{"building": "automatic", "level:2": "reviewed", "a": "independent", "b": "automatic"})
	if err != nil || len(c) != 2 || c[0].ID != "c" || c[1].Field != "graph" {
		t.Fatalf("wrong review scope: %v %+v", err, c)
	}
	if draft.Objects[0].Name != "A" || draft.Objects[1].Name != "2" || draft.Objects[2].Name != "C" || draft.Edges[0].Until == "" {
		t.Fatal("review policy changed protected data")
	}
}

func TestMergeRefusesEmptyOrUnrelatedInput(t *testing.T) {
	b := building(room("a", "A", 0, 4))
	other := b
	other.Lat = 1
	for _, incoming := range []plan.Building{building(), other} {
		if _, _, _, err := importer.Merge(b, b, incoming, nil); err == nil {
			t.Fatal("unsafe merge")
		}
	}
}

func TestMergeFreshDraftDoesNotShareVerticesWithSource(t *testing.T) {
	b := building(room("a", "A", 0, 6))
	draft, source, _, err := importer.Merge(plan.Building{}, plan.Building{}, b, nil)
	if err != nil {
		t.Fatal(err)
	}
	draft.Objects[0].Polygon[0].X = 9
	if source.Objects[0].Polygon[0].X != 0 {
		t.Fatal("draft edits corrupted source")
	}
}

func TestMergeReviewedProposalIsStableAcrossRetries(t *testing.T) {
	base := building(room("a", "A", 0, 6))
	var prior []importer.Conflict
	for _, id := range []string{"tmp-1", "tmp-2"} {
		next := building(room("new", "A", 0, 6), room(id, "B", 6, 10))
		draft, source, c, err := importer.Merge(base, base, next, map[string]string{"level:2": "reviewed"})
		if err != nil || len(c) != 1 || c[0].Field != "added" || !reflect.DeepEqual(draft, base) || !reflect.DeepEqual(source, base) {
			t.Fatalf("unapproved addition: %v %+v", err, c)
		}
		if prior != nil && !reflect.DeepEqual(c, prior) {
			t.Fatal("proposal changed on retry")
		}
		prior = c
	}
}

func TestMergeDisjointSnapshotCannotOverlayExistingPlan(t *testing.T) {
	b := building(room("a", "A", 0, 6))
	draft, source, c, err := importer.Merge(b, b, building(room("x", "A", 100, 110)), nil)
	if err != nil || len(c) != 2 || !reflect.DeepEqual(draft, b) || !reflect.DeepEqual(source, b) {
		t.Fatalf("expected to hold both removal and addition: %v %+v", err, c)
	}
}
