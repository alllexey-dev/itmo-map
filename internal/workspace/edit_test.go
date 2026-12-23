package workspace_test

import (
	"errors"
	"testing"

	"github.com/alllexey-dev/itmo-map/internal/demo"
	"github.com/alllexey-dev/itmo-map/internal/plan"
	"github.com/alllexey-dev/itmo-map/internal/workspace"
)

func TestRevertRetainsIndependentEdits(t *testing.T) {
	s := workspace.State{}
	for i := range 3 {
		b := demo.Building()
		if i >= 1 {
			b.Objects[0].Name = "A"
		}
		if i == 2 {
			b.Objects[1].Name = "B"
		}
		if err := s.Append(b, "", ""); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Revert(3, 2); err != nil {
		t.Fatal(err)
	}
	if got := s.Current().Plan.Objects; got[0].Name == "A" || got[1].Name != "B" {
		t.Fatal("unrelated change lost")
	}
	if !errors.Is(s.Revert(4, 2), workspace.ErrStale) {
		t.Fatal("overlap silently accepted")
	}
}
func TestPrivateAndStaleDrafts(t *testing.T) {
	s := workspace.State{Drafts: map[string]workspace.Draft{}}
	if e := s.Append(demo.Building(), "", ""); e != nil {
		t.Fatal(e)
	}
	d := s.Draft("a")
	d.Plan.Types = map[string]plan.Kind{}
	if s.Save("a", d, false) != workspace.ErrForbidden {
		t.Fatal("editor changed types")
	}
	if e := s.Save("a", d, true); e != nil {
		t.Fatal(e)
	}
	b := s.Draft("b")
	if b.Version != 0 || len(b.Plan.Types) == 0 {
		t.Fatal("private draft exposed")
	}
	if e := s.Release("a", 1, 1, ""); e != nil {
		t.Fatal(e)
	}
	if s.Save("b", b, true) != workspace.ErrStale {
		t.Fatal("stale draft accepted")
	}
}
func TestQuarantine(t *testing.T) {
	s := workspace.State{}
	for _, origin := range []string{"good", "bad"} {
		if e := s.Append(demo.Building(), "", origin); e != nil {
			t.Fatal(e)
		}
	}
	if err := s.Rollback(2, 1); err != nil {
		t.Fatal(err)
	}
	if err := s.Append(demo.Building(), "", "bad"); !errors.Is(err, workspace.ErrInvalid) {
		t.Fatal("bad revision returned")
	}
}

func TestReviewDoesNotTrackNewerDraft(t *testing.T) {
	s := workspace.State{Drafts: map[string]workspace.Draft{}}
	if e := s.Append(demo.Building(), "", ""); e != nil {
		t.Fatal(e)
	}
	d := s.Draft("editor")
	d.Plan.Name = "Reviewed"
	if e := s.Save("editor", d, false); e != nil {
		t.Fatal(e)
	}
	if e := s.Submit("editor", 1, 1); e != nil {
		t.Fatal(e)
	}
	d = s.Draft("editor")
	d.Plan.Name = "Not reviewed"
	if e := s.Save("editor", d, false); e != nil {
		t.Fatal(e)
	}
	if e := s.Take(s.Reviews[0].ID, "moderator", 1); e != nil {
		t.Fatal(e)
	}
	if e := s.Release("moderator", 1, 1, ""); e != nil {
		t.Fatal(e)
	}
	if s.Current().Plan.Name != "Reviewed" || s.Draft("editor").Plan.Name != "Not reviewed" {
		t.Fatal("review changed after submission")
	}
}

func TestPutAddsAndReplaces(t *testing.T) {
	s := workspace.State{}
	if err := s.Put(nil, ""); !errors.Is(err, workspace.ErrMissing) {
		t.Fatal("objects put on a missing plan")
	}
	if err := s.Append(demo.Building(), "", ""); err != nil {
		t.Fatal(err)
	}
	before := s.Current().Plan.Objects
	moved := before[0]
	moved.Name = "Moved"
	if err := s.Put([]plan.Object{moved, {ID: "new", Kind: "socket", Level: 2, W: .3, H: .3}}, "note"); err != nil {
		t.Fatal(err)
	}
	r := s.Current()
	if r.Number != 2 || r.Note != "note" || len(r.Plan.Objects) != len(before)+1 || r.Plan.Objects[0].Name != "Moved" {
		t.Fatal("objects not put")
	}
	if s.History[0].Plan.Objects[0].Name == "Moved" {
		t.Fatal("history changed")
	}
	twin := plan.Object{ID: "twin", Kind: "seat", Level: 2, Room: "1302", Name: "1", W: .5, H: .5}
	if err := s.Put([]plan.Object{twin}, ""); !errors.Is(err, workspace.ErrInvalid) || s.Current().Number != 2 {
		t.Fatal("invalid plan published")
	}
}
