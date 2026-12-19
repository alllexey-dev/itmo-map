package importer

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"

	"github.com/alllexey-dev/itmo-map/internal/plan"
	"github.com/google/uuid"
)

type graphNode struct {
	Geometry struct {
		Type        string
		Coordinates []float64
	}
	Properties struct {
		ID          json.Number
		Area        json.Number `json:"area_id"`
		Level       *int
		Access      string
		Outdoor     bool
		Transitions []struct {
			ID       json.Number
			Distance *float64
			Weight   float64
			Type     string
		}
	}
}

type areaRef struct {
	level  int
	source string
}

func addGraph(b *plan.Building, data []byte) error {
	var graph struct{ Features []graphNode }
	if err := json.Unmarshal(data, &graph); err != nil {
		return err
	}
	if len(graph.Features) == 0 || len(graph.Features) > 50000 {
		return errors.New("empty or oversized graph")
	}
	refs := map[areaRef][]string{}
	lo, hi := b.Objects[0].Point, b.Objects[0].Point
	for _, o := range b.Objects {
		lo.X, lo.Y = min(lo.X, o.X), min(lo.Y, o.Y)
		hi.X, hi.Y = max(hi.X, o.X), max(hi.Y, o.Y)
		if o.Source != "" {
			k := areaRef{o.Level, o.Source}
			refs[k] = append(refs[k], o.ID)
		}
	}
	index := map[json.Number]int{}
	linked := 0
	for i, f := range graph.Features {
		p, c := f.Properties, f.Geometry.Coordinates
		if _, ok := index[p.ID]; ok || p.ID == "" || f.Geometry.Type != "Point" || len(c) != 3 || !validCoords(c[0], c[1]) {
			return fmt.Errorf("invalid or duplicate node %d", i)
		}
		// Coordinates can contain interpolated stair heights. The integer
		// properties.level is authoritative where present.
		level := int(math.Round(c[2]))
		if p.Level != nil {
			level = *p.Level
		}
		if level < -20 || level > 200 {
			return fmt.Errorf("invalid level for node %d", i)
		}
		pt := project(b, c[0], c[1])
		if pt.X < lo.X-250 || pt.X > hi.X+250 || pt.Y < lo.Y-250 || pt.Y > hi.Y+250 {
			return fmt.Errorf("node %d outside building vicinity", i)
		}
		key := fmt.Sprintf("%s/node/%s/%d/%v", b.ID, p.ID, level, pt)
		n := plan.Node{ID: uuid.NewSHA1(uuid.NameSpaceURL, []byte(key)).String(), Point: pt, Level: level, Private: p.Access != "" && p.Access != "yes" && p.Access != "public"}
		if ids := refs[areaRef{level, p.Area.String()}]; len(ids) == 1 {
			n.Object = ids[0]
			linked++
		}
		b.Nodes = append(b.Nodes, n)
		index[p.ID] = i
	}
	if linked == 0 {
		return errors.New("no node matches an area on its floor")
	}
	for i, f := range graph.Features {
		from := b.Nodes[i]
		for _, tr := range f.Properties.Transitions {
			j, ok := index[tr.ID]
			if !ok || i == j || tr.Distance == nil || *tr.Distance < 0 || tr.Weight < 0 {
				return fmt.Errorf("invalid transition at node %d", i)
			}
			kind := "walk"
			switch tr.Type {
			case "stairs", "ramp", "lift":
				kind = tr.Type
			case "elevator":
				kind = "lift"
			case "straight", "walk":
				if f.Properties.Outdoor || graph.Features[j].Properties.Outdoor {
					kind = "yard"
				}
			default:
				return fmt.Errorf("unknown transition type at node %d", i)
			}
			b.Edges = append(b.Edges, plan.Edge{From: from.ID, To: b.Nodes[j].ID, Kind: kind, Distance: *tr.Distance, Weight: tr.Weight})
		}
	}
	if len(b.Edges) == 0 {
		return errors.New("no walking edges")
	}
	return nil
}
