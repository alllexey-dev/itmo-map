package plan

import (
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/peterstace/simplefeatures/geom"
)

type Report struct {
	Errors   []string `json:"errors"`
	Warnings []string `json:"warnings"`
}

func outline(o Object) geom.Geometry {
	pts := o.Polygon
	if len(pts) == 0 && o.W > 0 && o.H > 0 {
		s, c := math.Sincos(o.Angle * math.Pi / 180)
		for _, p := range []Point{{-1, -1}, {1, -1}, {1, 1}, {-1, 1}} {
			x, y := p.X*o.W/2, p.Y*o.H/2
			pts = append(pts, Point{o.X + c*x - s*y, o.Y + s*x + c*y})
		}
	}
	if len(pts) == 0 {
		return geom.Geometry{}
	}
	xy := make([]float64, 0, 2*len(pts)+2)
	for _, p := range pts {
		xy = append(xy, p.X, p.Y)
	}
	if pts[0] != pts[len(pts)-1] {
		xy = append(xy, pts[0].X, pts[0].Y)
	}
	return geom.NewPolygonXY(xy).AsGeometry()
}

// Validate applies release constraints. Drafts may be incomplete while being edited.
func Validate(b Building) Report {
	r := Report{Errors: []string{}, Warnings: []string{}}
	fail := func(id, msg string) { r.Errors = append(r.Errors, id+": "+msg) }
	warn := func(id, msg string) { r.Warnings = append(r.Warnings, id+": "+msg) }
	if b.ID == "" || strings.TrimSpace(b.Name) == "" || len(b.Objects) == 0 || math.Abs(b.Lat) > 90 || math.Abs(b.Lon) > 180 {
		fail("План", "нет названия, объектов или неверные координаты")
	}
	all := map[string]Object{}
	rooms := map[string]geom.Geometry{}
	entrances := map[string]bool{}
	targets, numbers := map[string]bool{}, map[string]bool{}
	for _, o := range b.Objects {
		if _, ok := all[o.ID]; ok || o.ID == "" || o.Kind == "" {
			fail(o.ID, "проверьте тип и уникальность идентификатора")
		}
		all[o.ID] = o
		if o.W < 0 || o.H < 0 {
			fail(o.ID, "отрицательный размер")
		}
		if o.Kind == "wall" && (len(o.Polygon) < 2 || o.Polygon[0] == o.Polygon[1]) {
			fail(o.ID, "у стены нет концов")
		}
		if o.Kind == "door" {
			entrances[o.Room] = true
			if o.Anchor == nil || o.Anchor.Kind != "wall" {
				fail(o.ID, "дверь без стены")
			}
		}
		if o.Kind != "wall" && (len(o.Polygon) > 0 || o.Kind == "room") {
			g := outline(o)
			if g.IsEmpty() {
				warn(o.ID, "нет контура")
			} else if g.Validate() != nil {
				fail(o.ID, "некорректный контур")
			} else if o.Kind == "room" {
				rooms[o.ID] = g
			}
		}
		for _, k := range []string{"visibleFrom", "visibleUntil"} {
			if v := o.Props[k]; v != "" {
				if _, err := time.Parse(time.RFC3339, v); err != nil {
					fail(o.ID, "неверная дата показа")
				}
			}
		}
	}
	nodes := map[string]bool{}
	for _, n := range b.Nodes {
		if nodes[n.ID] || n.ID == "" {
			fail(n.ID, "повтор узла")
		}
		nodes[n.ID] = true
		if n.Object != "" {
			entrances[n.Object] = true
			if o, ok := all[n.Object]; !ok || o.Level != n.Level {
				fail(n.ID, "не найден объект узла")
			}
		}
	}
	for _, e := range b.Edges {
		if !nodes[e.From] || !nodes[e.To] || e.Distance < 0 || e.Weight < 0 {
			fail(e.From, "проверьте путь")
		}
		if e.Until != "" {
			if _, err := time.Parse(time.RFC3339, e.Until); err != nil {
				fail(e.From, "неверный срок перекрытия")
			}
		}
		if e.Kind == "stairs" && e.StepFree {
			fail(e.From, "лестница не может быть безбарьерной")
		}
	}
	for _, o := range b.Objects {
		if o.Kind == "room" && !entrances[o.ID] {
			warn(o.Name, "нет входа")
		}
		if a := o.Anchor; a != nil {
			p, ok := all[a.ID]
			if !ok || p.Level != o.Level {
				if o.Kind == "socket" {
					warn(o.ID, "утрачена привязка")
				} else {
					fail(o.ID, "нет опоры на этаже")
				}
			} else {
				switch a.Kind {
				case "wall":
					if p.Kind != "wall" || len(p.Polygon) < 2 {
						fail(o.ID, "неверная стена")
						break
					}
					u, v := p.Polygon[0], p.Polygon[1]
					length := math.Hypot(v.X-u.X, v.Y-u.Y)
					margin := 0.0
					if o.Kind == "door" {
						margin = o.W / 2
						if length > 0 {
							cx := u.X + (v.X-u.X)*a.X/length
							cy := u.Y + (v.Y-u.Y)*a.X/length
							if math.Hypot(cx-o.X, cy-o.Y) > .005 || o.W <= 0 {
								fail(o.ID, "проверьте положение двери на стене")
							}
						}
					}
					if a.X < margin-1e-4 || a.X > length-margin+1e-4 || length == 0 {
						fail(o.ID, "привязка вне стены")
					}
				case "corner":
					if a.X < 0 || a.X != math.Trunc(a.X) || int(a.X) >= len(p.Polygon) && !(len(p.Polygon) == 0 && a.X < 4) {
						fail(o.ID, "нет такого угла")
					}
				case "parent":
				default:
					fail(o.ID, "неизвестная привязка")
				}
			}
			seen := map[string]bool{o.ID: true}
			for parent := a; parent != nil; parent = all[parent.ID].Anchor {
				if seen[parent.ID] || len(seen) > 256 {
					fail(o.ID, "циклическая или слишком глубокая привязка")
					break
				}
				seen[parent.ID] = true
			}
		}
		if o.Kind == "seat" && o.Name != "" {
			key := o.Room + ":" + strings.TrimSpace(o.Name)
			if numbers[key] {
				fail(o.Name, "повтор номера места")
			}
			numbers[key] = true
		}
		if bk := o.Booking; bk != nil {
			key := fmt.Sprint(bk.Target)
			if bk.Category <= 0 || bk.Target <= 0 || !bk.Confirmed || targets[key] || o.Kind != "seat" || strings.TrimSpace(o.Name) == "" {
				fail(o.ID, "неподтверждённая или повторная привязка брони")
			}
			targets[key] = true
		}
		if o.Room != "" || o.Booking != nil {
			g, ok := rooms[o.Room]
			if !ok || all[o.Room].Level != o.Level {
				if o.Booking != nil {
					fail(o.ID, "не найдено помещение места")
				} else {
					warn(o.ID, "проверьте помещение")
				}
				continue
			}
			if o.Kind == "door" || o.Kind == "wall" {
				continue
			}
			shape := outline(o)
			if shape.IsEmpty() {
				shape = geom.NewPointXY(o.X, o.Y).AsGeometry()
			}
			if shape.Validate() != nil {
				continue
			}
			if inside, err := geom.Covers(g, shape); err != nil || !inside {
				if o.Booking != nil {
					fail(o.ID, "место за пределами помещения")
				} else {
					warn(o.ID, "объект выходит за границу")
				}
			}
		}
	}
	return r
}
