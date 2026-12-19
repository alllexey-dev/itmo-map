package importer

import (
	"math"
	"slices"

	"github.com/alllexey-dev/itmo-map/internal/plan"
)

type motion struct {
	from, to plan.Point
	angle    float64
}

func (m motion) apply(p plan.Point) plan.Point {
	s, c := math.Sincos(m.angle)
	x, y := p.X-m.from.X, p.Y-m.from.Y
	return plan.Point{X: round(m.to.X + x*c - y*s), Y: round(m.to.Y + y*c + x*s)}
}

// Ordered vertices matter: an offset from the opposite wall endpoint
// or a different corner index is not the same physical anchor.
func rigid(old, next plan.Object) (motion, bool) {
	a, b := old.Polygon, next.Polygon
	if len(a) != len(b) {
		return motion{}, false
	}
	m := motion{old.Point, next.Point, (next.Angle - old.Angle) * math.Pi / 180}
	if len(a) >= 2 {
		heading := func(p []plan.Point) float64 { return math.Atan2(p[1].Y-p[0].Y, p[1].X-p[0].X) }
		delta := heading(b) - heading(a)
		m = motion{a[0], b[0], math.Atan2(math.Sin(delta), math.Cos(delta))}
		if math.Abs(m.angle) > math.Pi/2 {
			return motion{}, false
		}
		for i, p := range a {
			if distance(m.apply(p), b[i]) > .001 {
				return motion{}, false
			}
		}
	}
	return m, true
}

func follow(objects []plan.Object, before map[string]plan.Object, children map[string][]plan.Object) {
	pos := map[string]int{}
	for i, o := range objects {
		pos[o.ID] = i
	}
	moved := map[string]bool{}
	var walk func(string, motion)
	walk = func(id string, m motion) {
		if moved[id] {
			return
		}
		moved[id] = true
		for _, c := range children[id] {
			if moved[c.ID] {
				continue
			}
			o := &objects[pos[c.ID]]
			o.Point = m.apply(c.Point)
			o.Angle = c.Angle + m.angle*180/math.Pi
			o.Polygon = slices.Clone(c.Polygon)
			for i, p := range c.Polygon {
				o.Polygon[i] = m.apply(p)
			}
			walk(c.ID, m)
		}
	}
	for _, o := range objects {
		old, ok := before[o.ID]
		if !ok || len(children[o.ID]) == 0 || moved[o.ID] {
			continue
		}
		m, ok := rigid(old, o)
		if ok && (m.from != m.to || m.angle != 0) {
			walk(o.ID, m)
		}
	}
}
