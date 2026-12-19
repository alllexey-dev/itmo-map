package importer

import (
	"fmt"
	"math"
	"slices"

	"github.com/alllexey-dev/itmo-map/internal/plan"
	"github.com/google/uuid"
	"github.com/peterstace/simplefeatures/geom"
)

// A source ID (or ISU reference) is evidence, never authority to reassign
// a student link. The exact pass also keeps unchanged walls out of the
// much smaller, ambiguous candidate graph.
type matches struct {
	stable     map[string]string // incoming -> base UUID
	successors map[string][]plan.Object
	held       map[string]bool
}

func signature(o plan.Object) string {
	return fmt.Sprintf("%d:%s:%v:%v:%g:%g:%g", o.Level, o.Kind, o.Point, o.Polygon, o.W, o.H, o.Angle)
}

func match(old, next []plan.Object) matches {
	m := matches{map[string]string{}, map[string][]plan.Object{}, map[string]bool{}}
	original := map[string][]string{}
	incoming := map[string][]string{}
	for _, o := range old {
		k := signature(o)
		original[k] = append(original[k], o.ID)
	}
	for _, o := range next {
		k := signature(o)
		incoming[k] = append(incoming[k], o.ID)
	}
	done := map[string]bool{}
	for k, ids := range original {
		if len(ids) == 1 && len(incoming[k]) == 1 {
			m.stable[incoming[k][0]] = ids[0]
			done[ids[0]] = true
		}
	}
	type zone struct {
		kind        string
		level, x, y int
	}
	// Bucket anonymous wall segments by midpoint. In a wholesale redraw
	// comparing every old wall with every new wall would be quadratic.
	changed := map[zone][]plan.Object{}
	cell := func(o plan.Object) zone {
		k := zone{kind: o.Kind, level: o.Level}
		if o.Kind == "wall" && len(o.Polygon) == 2 {
			a, b := o.Polygon[0], o.Polygon[1]
			k.x = int(math.Floor((a.X + b.X) / 2))
			k.y = int(math.Floor((a.Y + b.Y) / 2))
		}
		return k
	}
	for _, o := range old {
		if !done[o.ID] {
			k := cell(o)
			if o.Kind == "wall" {
				for dx := -1; dx <= 1; dx++ {
					for dy := -1; dy <= 1; dy++ {
						c := zone{o.Kind, o.Level, k.x + dx, k.y + dy}
						changed[c] = append(changed[c], o)
					}
				}
			} else {
				changed[k] = append(changed[k], o)
			}
		}
	}
	predecessors := map[string]int{}
	strong := map[string]bool{}
	for _, n := range next {
		if m.stable[n.ID] != "" {
			continue
		}
		for _, o := range changed[cell(n)] {
			possible, sure := candidate(o, n)
			if possible {
				m.successors[o.ID] = append(m.successors[o.ID], n)
				predecessors[n.ID]++
				strong[n.ID] = sure
			}
		}
	}
	for id, successors := range m.successors {
		n := successors[0]
		if len(successors) == 1 && predecessors[n.ID] == 1 && strong[n.ID] {
			m.stable[n.ID] = id
			delete(m.successors, id)
		} else {
			for _, o := range successors {
				m.held[o.ID] = true
			}
		}
	}
	return m
}

func distance(a, b plan.Point) float64 { return math.Hypot(a.X-b.X, a.Y-b.Y) }

func area(o plan.Object) geom.Geometry {
	if len(o.Polygon) < 3 {
		return geom.Geometry{}
	}
	xy := make([]float64, 0, 2*len(o.Polygon)+2)
	for _, p := range o.Polygon {
		xy = append(xy, p.X, p.Y)
	}
	return geom.NewPolygonXY(append(xy, xy[0], xy[1])).AsGeometry()
}

// Separate "might be related" from "safe if unique in both directions".
// A small fragment of a room is not enough for automatic continuity.
func candidate(a, b plan.Object) (bool, bool) {
	if a.Level != b.Level || a.Kind != b.Kind {
		return false, false
	}
	ref := a.Source != "" && a.Source == b.Source || a.ISU != "" && a.ISU == b.ISU || a.ID == b.ID
	if a.Kind == "wall" && len(a.Polygon) == 2 && len(b.Polygon) == 2 {
		u, v := a.Polygon[0], a.Polygon[1]
		x, y := b.Polygon[0], b.Polygon[1]
		shift := max(distance(u, x), distance(v, y))
		close := shift <= 1 || max(distance(u, y), distance(v, x)) <= 1
		// Reversing the endpoints changes the meaning of an anchored offset.
		return ref || close, shift <= 1 && math.Abs(distance(u, v)-distance(x, y)) < .005
	}
	if len(a.Polygon) >= 3 && len(b.Polygon) >= 3 {
		p, q := area(a), area(b)
		if !p.Envelope().Intersects(q.Envelope()) {
			return ref, false
		}
		cut, err := geom.Intersection(p, q)
		if err != nil {
			return true, false
		}
		return ref || cut.Area() > .25*min(p.Area(), q.Area()), cut.Area() > .75*max(p.Area(), q.Area())
	}
	d := distance(a.Point, b.Point)
	return ref || d < .25, d < .25 && len(a.Polygon) == len(b.Polygon) && (ref || a.W == b.W && a.H == b.H)
}

func remap(b plan.Building, ids map[string]string) plan.Building {
	id := func(k string) string {
		if v, ok := ids[k]; ok {
			return v
		}
		return k
	}
	b.Objects = slices.Clone(b.Objects)
	b.Nodes = slices.Clone(b.Nodes)
	for i, o := range b.Objects {
		o.ID, o.Room = id(o.ID), id(o.Room)
		if o.Anchor != nil {
			a := *o.Anchor
			a.ID = id(a.ID)
			o.Anchor = &a
		}
		b.Objects[i] = o
	}
	for i, n := range b.Nodes {
		b.Nodes[i].Object = id(n.Object)
	}
	return b
}

// Pending candidates have no durable identity yet. Make repeated review
// packets comparable without using a proposal ID as an accepted plan UUID.
func (m matches) proposals(r *review, b plan.Building) plan.Building {
	ids := map[string]string{}
	for i, o := range b.Objects {
		if m.stable[o.ID] != "" || (!m.held[o.ID] && r.mode(o) == "automatic") {
			continue
		}
		key := fmt.Sprintf("%s/proposal/%d/%s", b.ID, i, signature(o))
		id := uuid.NewSHA1(uuid.NameSpaceURL, []byte(key)).String()
		ids[o.ID] = id
		if m.held[o.ID] {
			m.held[id] = true
		}
	}
	if len(ids) == 0 {
		return b
	}
	for _, opts := range m.successors {
		for i, o := range opts {
			opts[i].ID = ids[o.ID]
		}
	}
	return remap(b, ids)
}
