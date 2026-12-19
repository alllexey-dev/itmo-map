package plan_test

import (
	"slices"
	"strings"
	"testing"

	"github.com/alllexey-dev/itmo-map/internal/demo"
	"github.com/alllexey-dev/itmo-map/internal/plan"
)

func TestValidateDemo(t *testing.T) {
	if r := plan.Validate(demo.Building()); len(r.Errors) != 0 {
		t.Fatal(r.Errors)
	}
}

// The wall and the room share one segment. The door is exactly flush with
// its left endpoint and the wide seat touches the right edge of the room.
func studio() plan.Building {
	return plan.Building{ID: "test", Name: "Synthetic", Objects: []plan.Object{
		{ID: "room", Kind: "room", Name: "A", Polygon: []plan.Point{{}, {X: 6}, {X: 6, Y: 4}, {Y: 4}}},
		{ID: "wall", Kind: "wall", Point: plan.Point{X: 3, Y: 4}, Polygon: []plan.Point{{Y: 4}, {X: 6, Y: 4}}},
		{ID: "door", Kind: "door", Room: "room", Point: plan.Point{X: .5, Y: 4}, W: 1, H: .1, Anchor: &plan.Anchor{ID: "wall", Kind: "wall", X: .5}},
		{ID: "seat", Kind: "seat", Name: "7", Room: "room", Point: plan.Point{X: 5, Y: 2}, W: 2, H: 1, Booking: &plan.Booking{Category: 10, Target: 70, Confirmed: true}},
		{ID: "other", Kind: "seat", Name: "8", Room: "room", Point: plan.Point{X: 2, Y: 2}, W: 2, H: 1, Booking: &plan.Booking{Category: 10, Target: 80, Confirmed: true}},
	}, Nodes: []plan.Node{{ID: "a", Object: "door"}, {ID: "b"}}, Edges: []plan.Edge{{From: "a", To: "b", Kind: "walk", Distance: 3}}}
}

func TestValidateEdgesAndFootprints(t *testing.T) {
	if r := plan.Validate(studio()); len(r.Errors)+len(r.Warnings) != 0 {
		t.Fatalf("flush edges should fit: %+v", r)
	}
	for _, test := range []struct {
		name, id string
		edit     func(*plan.Building)
	}{
		{"door not on wall", "door", func(b *plan.Building) { b.Objects[2].X += 1 }},
		{"zero length wall", "wall", func(b *plan.Building) { b.Objects[1].Polygon[1] = b.Objects[1].Polygon[0] }},
		{"self-crossing room", "room", func(b *plan.Building) { p := b.Objects[0].Polygon; p[1], p[2] = p[2], p[1] }},
		{"rotated seat crosses wall despite center inside", "seat", func(b *plan.Building) { b.Objects[3].Angle = 30 }},
		{"different room floor", "seat", func(b *plan.Building) { b.Objects[3].Level = 1 }},
		{"duplicate target", "other", func(b *plan.Building) { b.Objects[4].Booking.Target = b.Objects[3].Booking.Target }},
		{"unconfirmed target", "seat", func(b *plan.Building) { b.Objects[3].Booking.Confirmed = false }},
		{"unanchored door", "door", func(b *plan.Building) { b.Objects[2].Anchor = nil }},
		{"missing support", "door", func(b *plan.Building) { b.Objects[2].Anchor.ID = "removed" }},
		{"door too close to wall endpoint", "door", func(b *plan.Building) { b.Objects[2].W = 1.1 }},
		{"support on different floor", "door", func(b *plan.Building) { b.Objects[1].Level = 1 }},
		{"missing corner", "seat", func(b *plan.Building) { b.Objects[3].Anchor = &plan.Anchor{Kind: "corner", ID: "room", X: 4} }},
		{"cycle", "seat", func(b *plan.Building) {
			b.Objects[3].Anchor = &plan.Anchor{Kind: "parent", ID: "other", X: 3}
			b.Objects[4].Anchor = &plan.Anchor{Kind: "parent", ID: "seat", X: -3}
		}},
		{"dangling transition", "a", func(b *plan.Building) { b.Edges[0].To = "removed" }},
		{"inaccessible transition", "a", func(b *plan.Building) { b.Edges[0].Kind = "stairs"; b.Edges[0].StepFree = true }},
		{"malformed expiry", "a", func(b *plan.Building) { b.Edges[0].Until = "tomorrow" }},
	} {
		t.Run(test.name, func(t *testing.T) {
			b := studio()
			test.edit(&b)
			r := plan.Validate(b)
			if !slices.ContainsFunc(r.Errors, func(s string) bool { return strings.HasPrefix(s, test.id+":") }) {
				t.Fatalf("expected blocking issue on %s: %+v", test.id, r)
			}
		})
	}
}

func TestValidateNonBookableObjectsWarnRatherThanBlock(t *testing.T) {
	b := studio()
	b.Objects = append(b.Objects, plan.Object{ID: "socket", Kind: "socket", Room: "room", Anchor: &plan.Anchor{Kind: "wall", ID: "gone"}, Point: plan.Point{X: 1, Y: 1}})
	b.Objects[3].Kind = "chair"
	b.Objects[3].Booking = nil
	b.Objects[3].X = 7
	r := plan.Validate(b)
	if len(r.Errors) > 0 || len(r.Warnings) < 2 {
		t.Fatalf("expected non-blocking issues for lost socket and misplaced furniture: %+v", r)
	}
}
