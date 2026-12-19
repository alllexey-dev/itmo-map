package importer

import (
	"errors"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strconv"
	"strings"

	"github.com/alllexey-dev/itmo-map/internal/plan"
)

// Conflict is private review material, not part of a published building.
// For identity conflicts Incoming lists possible successors, never a redirect.
type Conflict struct {
	ID       string `json:"id"`
	Field    string `json:"field"`
	Base     any    `json:"base"`
	Local    any    `json:"local"`
	Incoming any    `json:"incoming"`
}

type review struct {
	modes     map[string]string
	conflicts []Conflict
}

func (r *review) mode(o plan.Object) string {
	keys := []string{"building"}
	if o.ID != "" {
		keys = []string{o.ID, o.Room, "level:" + strconv.Itoa(o.Level), "building"}
	}
	for _, k := range keys {
		if k != "" && r.modes[k] != "" {
			return r.modes[k]
		}
	}
	return "automatic"
}

func (r *review) hold(id, key string, old, local, next any) {
	r.conflicts = append(r.conflicts, Conflict{id, key, old, local, next})
}

// Return both the value for the draft and the new comparison base. Advance
// the base only on acceptance so a retry doesn't silently clear a conflict.
func field[T any](r *review, id, mode, key string, old, local, next T) (T, T) {
	switch {
	case reflect.DeepEqual(next, old):
		return local, old
	case reflect.DeepEqual(next, local):
		return local, next
	case mode == "independent":
		return local, next
	case mode == "automatic" && reflect.DeepEqual(old, local):
		return next, next
	default:
		r.hold(id, key, old, local, next)
		return local, old
	}
}

type shape struct {
	plan.Point
	Polygon []plan.Point `json:"polygon,omitempty"`
}

func outline(o plan.Object) shape { return shape{o.Point, o.Polygon} }

func prop(p map[string]string, k string) *string {
	if v, ok := p[k]; ok {
		return &v
	}
	return nil
}
func put(o *plan.Object, k string, v *string) {
	if v == nil {
		delete(o.Props, k)
		return
	}
	if o.Props == nil {
		o.Props = map[string]string{}
	}
	o.Props[k] = *v
}

func (r *review) object(old, local, next plan.Object, children []plan.Object) (plan.Object, plan.Object) {
	id, mode := old.ID, r.mode(old)
	d, s := local, next
	d.Name, s.Name = field(r, id, mode, "name", old.Name, local.Name, next.Name)
	d.ISU, s.ISU = field(r, id, mode, "isu", old.ISU, local.ISU, next.ISU)
	d.Source, s.Source = field(r, id, mode, "source", old.Source, local.Source, next.Source)
	d.W, s.W = field(r, id, mode, "w", old.W, local.W, next.W)
	d.H, s.H = field(r, id, mode, "h", old.H, local.H, next.H)
	d.Angle, s.Angle = field(r, id, mode, "angle", old.Angle, local.Angle, next.Angle)
	d.Room, s.Room = field(r, id, mode, "room", old.Room, local.Room, next.Room)
	d.Anchor, s.Anchor = field(r, id, mode, "anchor", old.Anchor, local.Anchor, next.Anchor)
	d.Props, s.Props = maps.Clone(local.Props), maps.Clone(next.Props)
	keys := maps.Clone(old.Props)
	if keys == nil {
		keys = map[string]string{}
	}
	maps.Copy(keys, next.Props)
	for _, k := range slices.Sorted(maps.Keys(keys)) {
		v, b := field(r, id, mode, "props."+k, prop(old.Props, k), prop(local.Props, k), prop(next.Props, k))
		put(&d, k, v)
		put(&s, k, b)
	}
	// Position and the absolute contour must not diverge. Retain the whole
	// support when a dependent might lose its physical anchor.
	curr, base := field(r, id, mode, "geometry", outline(old), outline(local), outline(next))
	d.Point, d.Polygon = curr.Point, curr.Polygon
	s.Point, s.Polygon = base.Point, base.Polygon
	if !reflect.DeepEqual(outline(d), outline(local)) && len(children) > 0 {
		if _, ok := rigid(local, d); !ok {
			r.hold(id, "anchor", outline(old), outline(local), outline(next))
			d.Point, d.Polygon = local.Point, local.Polygon
			s.Point, s.Polygon = old.Point, old.Polygon
		}
	}
	return d, s
}

func index(objects []plan.Object) (map[string]plan.Object, error) {
	result := make(map[string]plan.Object, len(objects))
	for _, o := range objects {
		if _, ok := result[o.ID]; ok || o.ID == "" {
			return nil, errors.New("missing or duplicate internal object ID")
		}
		result[o.ID] = o
	}
	return result, nil
}

// Merge combines the last accepted upstream values, the authored draft and
// a new Read. Persist draft, source and conflicts together. The first call
// requires empty base and local. All IDs in local refer to the prior base.
func Merge(base, local, incoming plan.Building, modes map[string]string) (draft, source plan.Building, conflicts []Conflict, err error) {
	r := review{modes: modes, conflicts: []Conflict{}}
	for _, v := range modes {
		if v != "automatic" && v != "independent" && v != "reviewed" {
			err = fmt.Errorf("unknown import mode %q", v)
			return
		}
	}
	if incoming.ID == "" || len(incoming.Objects) == 0 {
		err = errors.New("refusing empty source")
		return
	}
	if _, err = index(incoming.Objects); err != nil {
		return
	}
	if base.ID == "" && local.ID == "" && len(local.Objects) == 0 {
		if r.mode(plan.Object{}) != "automatic" {
			err = errors.New("initial import requires automatic mode")
			return
		}
		return editable(incoming), incoming, r.conflicts, nil
	}
	if base.ID != local.ID || base.ID != incoming.ID || base.Source != incoming.Source || base.Lat != incoming.Lat || base.Lon != incoming.Lon {
		err = errors.New("building or coordinate frame changed; review required")
		return
	}
	original, err := index(base.Objects)
	if err != nil {
		return
	}
	current, err := index(local.Objects)
	if err != nil {
		return
	}
	children := map[string][]plan.Object{}
	for _, o := range local.Objects {
		if o.Anchor != nil {
			children[o.Anchor.ID] = append(children[o.Anchor.ID], o)
		}
	}
	matches := match(base.Objects, incoming.Objects)
	// A completely disjoint snapshot may be the wrong archive. Holding
	// removals alone would still overlay two unrelated plans.
	if len(matches.stable) == 0 && r.mode(plan.Object{}) == "automatic" {
		r.modes = map[string]string{"building": "reviewed"}
		for k, v := range modes {
			if v == "independent" {
				r.modes[k] = v
			}
		}
	}
	incoming = matches.proposals(&r, incoming)
	incoming = remap(incoming, matches.stable)
	updated, err := index(incoming.Objects)
	if err != nil {
		return
	}

	draft, source = local, incoming
	draft.Objects = slices.Clone(local.Objects)
	source.Objects = nil
	mode := r.mode(plan.Object{})
	draft.Name, source.Name = field(&r, base.ID, mode, "name", base.Name, local.Name, incoming.Name)
	draft.Bearing, source.Bearing = field(&r, base.ID, mode, "bearing", base.Bearing, local.Bearing, incoming.Bearing)
	positions := map[string]int{}
	for i, o := range local.Objects {
		positions[o.ID] = i
	}
	for _, old := range base.Objects {
		id := old.ID
		here, exists := current[id]
		next, found := updated[id]
		accepted := old
		switch {
		case !found || matches.held[id]:
			if r.mode(old) != "independent" && exists {
				key := "removed"
				var replacements any
				if options := matches.successors[id]; len(options) > 0 {
					key = "identity"
					replacements = options
				}
				r.hold(id, key, old, here, replacements)
				for _, child := range children[id] {
					r.hold(child.ID, "anchor", old, child.Anchor, replacements)
				}
			}
		case !exists:
			if !reflect.DeepEqual(old, next) && r.mode(old) != "independent" {
				r.hold(id, "deletedLocally", old, nil, next)
			}
		default:
			draft.Objects[positions[id]], accepted = r.object(old, here, next, children[id])
		}
		source.Objects = append(source.Objects, accepted)
	}
	for _, n := range incoming.Objects {
		if _, ok := original[n.ID]; ok || matches.held[n.ID] {
			continue
		}
		switch r.mode(n) {
		case "independent":
			continue
		case "reviewed":
			r.hold(n.ID, "added", nil, nil, n)
			continue
		}
		if _, ok := current[n.ID]; ok {
			r.hold(n.ID, "identity", nil, current[n.ID], n)
			continue
		}
		draft.Objects = append(draft.Objects, n)
		source.Objects = append(source.Objects, n)
	}
	aliases(draft.Objects, current)
	follow(draft.Objects, current, children)
	r.graph(base, local, incoming, &draft, &source)
	return editable(draft), source, r.conflicts, nil
}

func aliases(objects []plan.Object, before map[string]plan.Object) {
	names := map[string]int{}
	oldNames := map[string]int{}
	key := func(s string) string { return strings.ToLower(strings.TrimSpace(s)) }
	for _, o := range before {
		if o.Kind == "room" {
			oldNames[key(o.Name)]++
		}
	}
	for _, o := range objects {
		if o.Kind == "room" {
			names[key(o.Name)]++
		}
	}
	for i, o := range objects {
		prior := before[o.ID]
		if o.Kind != "room" || prior.Name == "" || key(prior.Name) == key(o.Name) || names[key(prior.Name)] > 0 || oldNames[key(prior.Name)] != 1 {
			continue
		}
		values := strings.Split(o.Props["aliases"], ",")
		if !slices.Contains(values, prior.Name) {
			alias := strings.Trim(strings.Join(append(values, prior.Name), ","), ",")
			objects[i].Props = maps.Clone(o.Props)
			put(&objects[i], "aliases", &alias)
		}
	}
}

type graph struct {
	Nodes []plan.Node `json:"nodes"`
	Edges []plan.Edge `json:"edges"`
}

// Treat connectivity as a unit: an independently accepted edge may refer to
// a held room, a replaced node, a private corridor or a local timed closure.
func (r *review) graph(base, local, incoming plan.Building, draft, source *plan.Building) {
	mode := r.mode(plan.Object{})
	for _, m := range r.modes {
		if m != "automatic" && mode == "automatic" {
			mode = "reviewed"
		}
	}
	for _, c := range r.conflicts {
		if mode == "automatic" && (c.Field == "removed" || c.Field == "identity" || c.Field == "anchor") {
			mode = "reviewed"
			break
		}
	}
	ids := map[string]int{}
	for _, o := range draft.Objects {
		ids[o.ID] = o.Level
	}
	for _, n := range incoming.Nodes {
		if level, ok := ids[n.Object]; n.Object != "" && (!ok || level != n.Level) {
			mode = "reviewed"
			break
		}
	}
	d, s := field(r, base.ID, mode, "graph", graph{base.Nodes, base.Edges}, graph{local.Nodes, local.Edges}, graph{incoming.Nodes, incoming.Edges})
	draft.Nodes, draft.Edges = d.Nodes, d.Edges
	source.Nodes, source.Edges = s.Nodes, s.Edges
}

// The caller may edit the returned draft in place. In particular later
// vertex edits must never mutate the upstream comparison base.
func editable(b plan.Building) plan.Building {
	b.Objects = slices.Clone(b.Objects)
	b.Nodes = slices.Clone(b.Nodes)
	b.Edges = slices.Clone(b.Edges)
	b.Types = maps.Clone(b.Types)
	for i, o := range b.Objects {
		o.Polygon = slices.Clone(o.Polygon)
		o.Props = maps.Clone(o.Props)
		if o.Anchor != nil {
			a := *o.Anchor
			o.Anchor = &a
		}
		if o.Booking != nil {
			bk := *o.Booking
			o.Booking = &bk
		}
		b.Objects[i] = o
	}
	return b
}
