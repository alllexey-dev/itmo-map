// Package demo builds a fictional, non-georeferenced floor. No real targets.
package demo

import (
	"fmt"
	"math"
	"strconv"

	"github.com/alllexey-dev/itmo-map/internal/plan"
)

func Building() plan.Building {
	b := plan.Building{ID: "demo", Name: "Учебный корпус", Types: map[string]plan.Kind{
		"printer": {Name: "Принтер", Icon: "printer", Color: "#8165bd", Aliases: []string{"печать"}, Fields: []string{"Формат", "Цена:number"}},
	}}
	p := func(x, y float64) plan.Point { return plan.Point{X: x, Y: y} }
	add := func(o plan.Object) { b.Objects = append(b.Objects, o) }
	area := func(id, title string, level int, x, y, w, h float64) {
		add(plan.Object{ID: id, Kind: "room", Name: id, Level: level, Point: p(x+w/2, y+h/2), Polygon: []plan.Point{p(x, y), p(x+w, y), p(x+w, y+h), p(x, y+h)}, Props: map[string]string{"title": title}})
	}
	area("1302", "Тихий коворкинг", 2, 0, 0, 10.6, 7.25)
	area("1303", "Переговорная", 2, -5, 0, 5, 7.25)
	area("1202", "Читальный зал", 1, 0, 0, 10.6, 7.25)
	for _, l := range []int{1, 2} {
		suffix := strconv.Itoa(l)
		add(plan.Object{ID: "hall" + suffix, Kind: "corridor", Name: "", Level: l, Point: p(2.8, 8.5), Polygon: []plan.Point{p(-5, 7.25), p(10.6, 7.25), p(10.6, 10), p(-5, 10)}})
		for _, v := range []struct {
			id, k, name string
			x           float64
		}{{"s", "stairs", "Лестница", -4}, {"l", "lift", "Лифт", 9.6}} {
			add(plan.Object{ID: v.id + suffix, Kind: v.k, Name: v.name, Point: p(v.x, 8.5), Level: l, W: 1.35, H: 1.35})
		}
	}
	wall := func(id string, level int, a, z plan.Point) {
		add(plan.Object{ID: id, Kind: "wall", Level: level, Point: p((a.X+z.X)/2, (a.Y+z.Y)/2), W: math.Hypot(a.X-z.X, a.Y-z.Y), H: .2, Polygon: []plan.Point{a, z}})
	}
	door := func(id, room string, level int, at plan.Point, in string, x float64) {
		add(plan.Object{ID: id, Kind: "door", Level: level, Point: at, W: 1.2, H: .2, Room: room, Anchor: &plan.Anchor{Kind: "wall", ID: in, X: x}})
	}
	wall("wall", 2, p(0, 7.25), p(10.6, 7.25))
	for _, l := range []int{1, 2} {
		v := strconv.Itoa(l)
		wall("top"+v, l, p(-5, 0), p(10.6, 0))
		wall("east"+v, l, p(10.6, 0), p(10.6, 10))
		wall("bottom"+v, l, p(10.6, 10), p(-5, 10))
		wall("west"+v, l, p(-5, 10), p(-5, 0))
		wall("between"+v, l, p(0, 0), p(0, 7.25))
	}
	wall("wall1202", 1, p(0, 7.25), p(10.6, 7.25))
	wall("wall1303", 2, p(-5, 7.25), p(0, 7.25))
	door("door1202", "1202", 1, p(2.4, 7.25), "wall1202", 2.4)
	door("door1303", "1303", 2, p(-2, 7.25), "wall1303", 3)
	door("front", "", 1, p(0, 10), "bottom1", 10.6)
	add(plan.Object{ID: "door", Kind: "door", Level: 2, Point: p(2.4, 7.25), W: 1.2, H: .14, Room: "1302", Anchor: &plan.Anchor{Kind: "wall", ID: "wall", X: 2.4}})
	add(plan.Object{ID: "entrance", Name: "Вход", Kind: "entrance", Point: p(0, 9.7), Level: 1})
	add(plan.Object{ID: "cool", Name: "Кулер", Kind: "cooler", Point: p(.5, .7), W: .5, H: .5, Level: 2, Room: "1302"})
	add(plan.Object{ID: "socket", Name: "Розетка", Kind: "socket", Point: p(.3, 4), W: .35, H: .35, Level: 2, Room: "1302"})
	add(plan.Object{ID: "print", Name: "Принтер", Kind: "printer", Point: p(5.8, 9.4), W: .6, H: .6, Level: 2, Props: map[string]string{"Формат": "A4", "Цена": "5"}})
	for _, pair := range []string{"left", "right", "upper", "counter"} {
		x, y, w, h := 4.25, 5.98, 1.66, 2.1
		switch pair {
		case "right":
			x = 7
		case "upper":
			x, y = 6.35, 1.25
		case "counter":
			x, y, w, h = 9.9, 3.625, 1, 6.85
		}
		add(plan.Object{ID: pair, Kind: "desk", Level: 2, Room: "1302", Point: p(x, y), W: w, H: h})
		for i := 0; i < 4; i++ {
			n := i + 1
			side := "left"
			dx, dy := float64(i/2)*.82-.41, float64(i%2)*1.02-.51
			sw, sh := .78, .98
			if i >= 2 {
				side = "right"
			}
			switch pair {
			case "right":
				n += 4
			case "upper":
				n += 10
			case "counter":
				n = 12 - i
				dx, dy = 0, float64(i)*1.7-2.55
				sw, sh = .93, 1.63
				side = "left"
			}
			o := plan.Object{ID: fmt.Sprintf("demo-%s-%d", pair, i), Kind: "seat", Level: 2, Room: "1302", Name: strconv.Itoa(n), Point: p(x+dx, y+dy), W: sw, H: sh, Props: map[string]string{"side": side}, Booking: &plan.Booking{Category: 1262, Target: n, Confirmed: true}, Anchor: &plan.Anchor{Kind: "parent", ID: pair, X: dx, Y: dy}}
			if pair == "upper" && i < 2 {
				o.Kind = "chair"
				o.W = .47
				o.H = .5
				o.Name = ""
				o.Booking = nil
				o.X = x - 1.11
				o.Anchor.X = -1.11
			}
			add(o)
		}
	}
	pts := map[string]plan.Point{}
	node := func(id, obj string, x, y float64, l int) {
		pts[id] = p(x, y)
		b.Nodes = append(b.Nodes, plan.Node{ID: id, Object: obj, Point: pts[id], Level: l})
	}
	link := func(a, c, k string) {
		d := math.Hypot(pts[a].X-pts[c].X, pts[a].Y-pts[c].Y)
		if k != "walk" {
			d = 4
		}
		for i := 0; i < 2; i++ {
			b.Edges = append(b.Edges, plan.Edge{From: a, To: c, Kind: k, Distance: d, StepFree: k != "stairs"})
			a, c = c, a
		}
	}
	for l := 1; l <= 2; l++ {
		v := strconv.Itoa(l)
		node("s"+v, "s"+v, -4, 8.5, l)
		node("l"+v, "l"+v, 9.6, 8.5, l)
		node("mid"+v, "", 2.4, 8.5, l)
		node("cross"+v, "", 0, 8.5, l)
		link("s"+v, "cross"+v, "walk")
		link("cross"+v, "mid"+v, "walk")
		link("mid"+v, "l"+v, "walk")
	}
	node("e", "entrance", 0, 9.7, 1)
	link("e", "cross1", "walk")
	node("d", "door", 2.4, 7.25, 2)
	link("d", "mid2", "walk")
	node("r", "1202", 2.4, 7.25, 1)
	link("r", "mid1", "walk")
	node("p", "1303", -2, 7.25, 2)
	link("p", "s2", "walk")
	link("l1", "l2", "lift")
	link("s1", "s2", "stairs")
	return b
}
