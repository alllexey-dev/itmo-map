// Package plan is the portable metric document shared by editor, importer and publisher.
package plan

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}
type Anchor struct {
	Kind string  `json:"kind"` // parent, wall, corner
	ID   string  `json:"id"`
	X    float64 `json:"x"`
	Y    float64 `json:"y"`
}
type Booking struct {
	Category  int  `json:"category"`
	Target    int  `json:"target"`
	Confirmed bool `json:"confirmed"`
}
type Object struct {
	ID     string `json:"id"`
	Kind   string `json:"kind"` // room, corridor, wall, door, desk, seat, chair, socket, cooler, ...
	Level  int    `json:"level"`
	Name   string `json:"name"`
	Source string `json:"source,omitempty"`
	ISU    string `json:"isu,omitempty"`
	Room   string `json:"room,omitempty"`
	Point
	W       float64           `json:"w,omitempty"`
	H       float64           `json:"h,omitempty"`
	Angle   float64           `json:"angle,omitempty"`
	Polygon []Point           `json:"polygon,omitempty"`
	Anchor  *Anchor           `json:"anchor,omitempty"`
	Booking *Booking          `json:"booking,omitempty"`
	Props   map[string]string `json:"props,omitempty"`
}
type Kind struct {
	Name    string   `json:"name"`
	Color   string   `json:"color"`
	Icon    string   `json:"icon"`
	Aliases []string `json:"aliases,omitempty"`
	Fields  []string `json:"fields,omitempty"`
}
type Node struct {
	ID    string `json:"id"`
	Level int    `json:"level"`
	Point
	Object  string `json:"object,omitempty"`
	Private bool   `json:"private,omitempty"`
}
type Edge struct {
	Weight   float64 `json:"weight,omitempty"`
	From     string  `json:"from"`
	To       string  `json:"to"`
	Kind     string  `json:"kind"` // walk, stairs, lift, ramp, yard
	Distance float64 `json:"distance"`
	StepFree bool    `json:"stepFree,omitempty"`
	Until    string  `json:"until,omitempty"` // RFC3339
	Reason   string  `json:"reason,omitempty"`
}
type Template struct {
	Name    string   `json:"name"`
	Version int      `json:"version"`
	Objects []Object `json:"objects"`
}
type Building struct {
	Templates map[string]Template `json:"templates,omitempty"`
	ID        string              `json:"id"`
	Name      string              `json:"name"`
	Source    string              `json:"source,omitempty"`
	Lat       float64             `json:"lat"`
	Lon       float64             `json:"lon"`
	Bearing   float64             `json:"bearing"`
	Objects   []Object            `json:"objects"`
	Types     map[string]Kind     `json:"types"`
	Nodes     []Node              `json:"nodes"`
	Edges     []Edge              `json:"edges"`
}
