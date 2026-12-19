package importer

import (
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"

	"github.com/alllexey-dev/itmo-map/internal/plan"
	"github.com/google/uuid"
	"github.com/paulmach/orb"
	"github.com/paulmach/orb/encoding/mvt"
	"github.com/paulmach/orb/geojson"
	"github.com/peterstace/simplefeatures/geom"
)

// Geometry stays in integer tile units relative to the first tile until
// stitching is complete. Projecting each fragment separately creates cracks.
type tiles struct {
	zoom, extent, ox, oy int
	seen                 map[[2]int]bool
	bytes                int
	groups               map[string]*group
	order                []*group
}

type group struct {
	obj    plan.Object
	pieces []geom.Geometry
	label  *geom.XY
}

func newTiles() *tiles { return &tiles{seen: map[[2]int]bool{}, groups: map[string]*group{}} }

func (t *tiles) add(x, y int, data []byte) error {
	if t.zoom < 16 || t.zoom > 24 || min(x, y) < 0 || max(x, y) >= 1<<t.zoom {
		return errors.New("invalid tile coordinates")
	}
	if len(t.seen) == 0 {
		t.ox, t.oy = x, y
	}
	if len(t.seen) >= maxTiles || t.seen[[2]int{x, y}] {
		return errors.New("too many or duplicate tiles")
	}
	t.seen[[2]int{x, y}] = true
	data, err := unpack(data)
	if err != nil {
		return err
	}
	t.bytes += len(data)
	if len(data) < 2 || t.bytes > maxArchive {
		return errors.New("invalid tile size or expanded snapshot too large")
	}
	layers, err := mvt.Unmarshal(data)
	if err != nil {
		return err
	}
	for _, l := range layers {
		if l.Name != "walls" && l.Name != "area" && l.Name != "area_name" && l.Name != "poi" {
			continue
		}
		if t.extent == 0 {
			t.extent = int(l.Extent)
		}
		if int(l.Extent) != t.extent || t.extent < 256 || t.extent > 65536 {
			return errors.New("invalid or mixed layer extent")
		}
		dx, dy := float64((x-t.ox)*t.extent), float64((y-t.oy)*t.extent)
		for _, f := range l.Features {
			if err := t.consume(l.Name, f, dx, dy); err != nil {
				return err
			}
		}
	}
	return nil
}

func text(p geojson.Properties, k string) string {
	if p[k] == nil {
		return ""
	}
	return strings.TrimSpace(fmt.Sprint(p[k]))
}

func featureObject(layer string, p geojson.Properties) (plan.Object, error) {
	level, err := strconv.Atoi(text(p, "level"))
	if err != nil || level < -20 || level > 200 {
		return plan.Object{}, errors.New("invalid level")
	}
	if layer == "walls" {
		return plan.Object{Level: level, Kind: "wall"}, nil
	}
	o := plan.Object{Level: level, Kind: "room", Source: text(p, "id"), ISU: text(p, "isu:room_id"), Name: text(p, "ref"), Props: map[string]string{}}
	for _, k := range []string{"class", "subclass", "name:en"} {
		if v := text(p, k); v != "" {
			o.Props[k] = v
		}
	}
	title := text(p, "name:ru")
	if title == "" {
		title = text(p, "name")
	}
	if o.Name == "" {
		o.Name = title
	} else if title != "" && title != o.Name {
		o.Props["title"] = title
	}
	switch o.Props["class"] {
	case "footway", "corridor", "stairs":
		o.Kind = "corridor"
	}
	if layer == "poi" {
		o.Kind = "poi"
		if o.Props["subclass"] == "drinking_water" {
			o.Kind = "cooler"
		}
		o.W, o.H = .5, .5
	}
	return o, nil
}

func (t *tiles) consume(layer string, f *geojson.Feature, dx, dy float64) error {
	o, err := featureObject(layer, f.Properties)
	if err != nil {
		return err
	}
	key := fmt.Sprintf("%d/%s/%s", o.Level, o.Kind, o.Source)
	if o.Source == "" && layer != "walls" {
		key += fmt.Sprintf("/%q/%q/%q", o.Name, o.ISU, o.Props["subclass"])
		if layer == "poi" {
			if pt, ok := f.Geometry.(orb.Point); ok {
				key += fmt.Sprint(dx+pt[0], "/", dy+pt[1])
			}
		}
	}
	g := t.groups[key]
	if g == nil {
		g = &group{obj: o}
		t.groups[key] = g
		t.order = append(t.order, g)
	} else if g.obj.Name == "" && o.Name != "" {
		g.obj = o
	} else if (o.Name != "" && g.obj.Name != o.Name) || g.obj.ISU != o.ISU {
		return fmt.Errorf("inconsistent attributes for %s", key)
	}
	switch shape := f.Geometry.(type) {
	case orb.Point:
		if layer != "poi" && layer != "area_name" {
			return errors.New("unexpected point geometry")
		}
		pt := geom.XY{X: dx + shape[0], Y: dy + shape[1]}
		if g.label != nil && *g.label != pt {
			return fmt.Errorf("ambiguous label for %s", key)
		}
		g.label = &pt
	case orb.Polygon:
		// Adjacent anonymous areas are not necessarily the same room. Keep
		// complete, unlabeled interiors separate even when every tag agrees.
		if layer == "area" && o.Source == "" && o.Name == "" && o.ISU == "" && len(shape) > 0 {
			bounds := shape.Bound()
			if min(bounds.Min[0], bounds.Min[1]) > 0 && max(bounds.Max[0], bounds.Max[1]) < float64(t.extent) {
				g = &group{obj: o}
				t.order = append(t.order, g)
			}
		}
		return t.clip(g, shape, dx, dy)
	case orb.MultiPolygon:
		for _, poly := range shape {
			if err := t.clip(g, poly, dx, dy); err != nil {
				return err
			}
		}
	default:
		return fmt.Errorf("unexpected geometry in %s", layer)
	}
	return nil
}

func (t *tiles) clip(g *group, poly orb.Polygon, dx, dy float64) error {
	extent := float64(t.extent)
	rings := make([][]float64, len(poly))
	buffered := false
	for i, r := range poly {
		for _, p := range r {
			if p[0] < 0 || p[1] < 0 || p[0] > extent || p[1] > extent {
				buffered = true
			}
			rings[i] = append(rings[i], dx+p[0], dy+p[1])
		}
	}
	shape := geom.NewPolygonXY(rings...).AsGeometry()
	if shape.IsEmpty() {
		return errors.New("empty area geometry")
	}
	if err := shape.Validate(); err != nil {
		return fmt.Errorf("bad polygon %s: %w", g.obj.Source, err)
	}
	if buffered {
		// Drop the duplicated MVT buffer, not the adjacent tile's copy of
		// an entire room. A touch on the boundary contributes no surface.
		box := geom.NewEnvelopeXY(dx, dy, dx+extent, dy+extent).AsGeometry()
		clipped, err := geom.Intersection(shape, box)
		if err != nil {
			return err
		}
		shape = clipped.SnapToGrid(0)
	}
	for _, part := range shape.Dump() {
		if part.IsPolygon() && part.Area() > 0 {
			g.pieces = append(g.pieces, part)
		}
	}
	return nil
}

func (t *tiles) metric(b *plan.Building, p geom.XY) plan.Point {
	n := float64(int(1) << t.zoom)
	u := (float64(t.ox) + p.X/float64(t.extent)) / n
	v := (float64(t.oy) + p.Y/float64(t.extent)) / n
	return project(b, u*360-180, math.Atan(math.Sinh(math.Pi*(1-2*v)))*180/math.Pi)
}

func (t *tiles) finish(b *plan.Building) error {
	rooms := 0
	for _, g := range t.order {
		o := g.obj
		if len(g.pieces) == 0 && g.label == nil {
			continue
		}
		if g.label != nil {
			o.Point = t.metric(b, *g.label)
		}
		if len(g.pieces) == 0 {
			o.ID = uuid.NewString()
			b.Objects = append(b.Objects, o)
			continue
		}
		joined, err := geom.UnionMany(g.pieces)
		if err != nil {
			return fmt.Errorf("joining %s %s: %w", o.Kind, o.Source, err)
		}
		if err = joined.Validate(); err != nil {
			return fmt.Errorf("invalid join %s: %w", o.Source, err)
		}
		parts := joined.Dump()
		scale := 2 * math.Pi * 6378137 * math.Cos(b.Lat*math.Pi/180) / float64(t.extent<<t.zoom)
		for _, part := range parts {
			p, ok := part.AsPolygon()
			if !ok {
				return fmt.Errorf("non-polygon join for %s", o.Source)
			}
			if err = t.checkSeams(p, scale); err != nil {
				return fmt.Errorf("%s %s: %w", o.Kind, o.Source, err)
			}
		}
		for _, part := range parts {
			p := part.MustAsPolygon()
			// Remove clipped edge vertices within 3mm at the catalog latitude.
			if simple, err := p.Simplify(.003 / scale); err == nil && !simple.IsEmpty() {
				p = simple
			}
			if o.Kind == "wall" {
				for _, ring := range p.Coordinates() {
					t.wall(b, o, ring)
				}
				continue
			}
			if g.label == nil {
				pt, _ := p.PointOnSurface().XY()
				o.Point = t.metric(b, pt)
			}
			if joined.IsPolygon() && p.NumInteriorRings() == 0 {
				ring := p.ExteriorRing().Coordinates()
				for i := 0; i < ring.Length()-1; i++ {
					o.Polygon = append(o.Polygon, t.metric(b, ring.GetXY(i)))
				}
				if o.Kind == "room" {
					rooms++
				}
			} else if g.label != nil {
				// One contour cannot represent holes or disconnected parts. Preserve
				// the search and route label, never fill in an invented walkable area.
				o.Props["geometry"] = "label"
			} else {
				continue
			}
			o.ID = uuid.NewString()
			b.Objects = append(b.Objects, o)
			break
		}
	}
	if rooms == 0 {
		return errors.New("snapshot has no recoverable rooms")
	}
	return nil
}

func (t *tiles) checkSeams(p geom.Polygon, scale float64) error {
	e := float64(t.extent)
	for _, ring := range p.Coordinates() {
		for i := 1; i < ring.Length(); i++ {
			a, b := ring.GetXY(i-1), ring.GetXY(i)
			if (a.X == b.X && math.Mod(a.X, e) == 0 && math.Abs(a.Y-b.Y)*scale > .01) ||
				(a.Y == b.Y && math.Mod(a.Y, e) == 0 && math.Abs(a.X-b.X)*scale > .01) {
				return fmt.Errorf("unmatched tile seam at %v - %v", a, b)
			}
		}
	}
	return nil
}

func (t *tiles) wall(b *plan.Building, o plan.Object, r geom.Sequence) {
	for i := 1; i < r.Length(); i++ {
		a, z := t.metric(b, r.GetXY(i-1)), t.metric(b, r.GetXY(i))
		if a == z {
			continue
		}
		o.ID = uuid.NewString()
		o.Polygon = []plan.Point{a, z}
		o.Point = plan.Point{X: (a.X + z.X) / 2, Y: (a.Y + z.Y) / 2}
		b.Objects = append(b.Objects, o)
	}
}
