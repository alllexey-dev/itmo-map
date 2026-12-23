package workspace

import (
	"errors"
	"fmt"
	"github.com/alllexey-dev/itmo-map/internal/plan"
	"reflect"
	"slices"
	"time"
)

var (
	ErrMissing   = errors.New("План не найден")
	ErrWithdrawn = errors.New("План отозван")
	ErrStale     = errors.New("Версия изменилась. Сохраните локальную копию и обновите план")
	ErrForbidden = errors.New("Доступ запрещён")
	ErrInvalid   = errors.New("Исправьте ошибки плана перед публикацией")
)

func (s *State) Draft(actor string) Draft {
	if d, ok := s.Drafts[actor]; ok {
		return d
	}
	r := s.Current()
	return Draft{Plan: r.Plan, Base: r.Number}
}
func (s *State) Save(actor string, d Draft, admin bool) error {
	old := s.Draft(actor)
	if old.Plan.ID == "" {
		return ErrMissing
	}
	if old.Version != d.Version || old.Base != d.Base || s.Current().Number != d.Base {
		return ErrStale
	}
	if d.Plan.ID != old.Plan.ID || old.Plan.Source != d.Plan.Source || (!admin && !reflect.DeepEqual(old.Plan.Types, d.Plan.Types)) {
		return ErrForbidden
	}
	d.Version++
	s.Drafts[actor] = d
	return nil
}
func (s *State) Append(b plan.Building, note, origin string) error {
	if r := plan.Validate(b); len(r.Errors) > 0 {
		return fmt.Errorf("%w: %s", ErrInvalid, r.Errors[0])
	}
	if origin != "" && s.Quarantine[origin] {
		return ErrInvalid
	}
	s.Reviews = nil // Superseded submissions stay in the authors' drafts.
	s.History = append(s.History, Revision{b, s.Current().Number + 1, time.Now().UTC(), note, origin})
	if len(s.History) > 12 {
		s.History = s.History[len(s.History)-12:]
	}
	return nil
}

// Put adds objects to the published plan; one with a known ID replaces it.
func (s *State) Put(objects []plan.Object, note string) error {
	if s.Current().Number == 0 {
		return ErrMissing
	}
	next := s.Current().Plan
	next.Objects = slices.Clone(next.Objects)
	for _, o := range objects {
		if i := slices.IndexFunc(next.Objects, func(v plan.Object) bool { return v.ID == o.ID }); i >= 0 {
			next.Objects[i] = o
		} else {
			next.Objects = append(next.Objects, o)
		}
	}
	return s.Append(next, note, "")
}
func (s *State) Release(actor string, base, version int, note string) error {
	d, ok := s.Drafts[actor]
	if !ok || version != d.Version || base != d.Base || base != s.Current().Number {
		return ErrStale
	}
	if err := s.Append(d.Plan, note, ""); err != nil {
		return err
	}
	delete(s.Drafts, actor)
	return nil
}
func (s *State) Rollback(base, to int) error {
	if s.Current().Number != base {
		return ErrStale
	}
	for _, r := range s.History {
		if r.Number == to && to < base {
			if s.Quarantine == nil {
				s.Quarantine = map[string]bool{}
			}
			for _, v := range s.History {
				if v.Number > to && v.Origin != "" {
					s.Quarantine[v.Origin] = true
				}
			}
			return s.Append(r.Plan, fmt.Sprintf("Откат к версии %d", to), "")
		}
	}
	return ErrMissing
}

// Invert only objects touched by the selected release. A later overlapping
// change is a conflict, not permission to overwrite somebody else's work.
func (s *State) Revert(base, n int) error {
	if s.Current().Number != base {
		return ErrStale
	}
	i := slices.IndexFunc(s.History, func(r Revision) bool { return r.Number == n })
	if i <= 0 {
		return ErrMissing
	}
	prev, after, now := s.History[i-1].Plan, s.History[i].Plan, s.Current().Plan
	byID := func(objects []plan.Object) map[string]plan.Object {
		m := map[string]plan.Object{}
		for _, o := range objects {
			m[o.ID] = o
		}
		return m
	}
	a, b, c := byID(prev.Objects), byID(after.Objects), byID(now.Objects)
	restore := func(id string) error {
		if reflect.DeepEqual(a[id], b[id]) {
			return nil
		}
		if !reflect.DeepEqual(c[id], b[id]) {
			return ErrStale
		}
		if old, ok := a[id]; ok {
			c[id] = old
		} else {
			delete(c, id)
		}
		return nil
	}
	for id := range a {
		if e := restore(id); e != nil {
			return e
		}
	}
	for id := range b {
		if _, ok := a[id]; !ok {
			if e := restore(id); e != nil {
				return e
			}
		}
	}
	objects := []plan.Object{}
	for _, o := range append(slices.Clone(now.Objects), prev.Objects...) {
		if v, ok := c[o.ID]; ok {
			objects = append(objects, v)
			delete(c, o.ID)
		}
	}
	// Graph and catalog fields are each reverted as a unit.
	prev.Objects = nil
	after.Objects = nil
	now.Objects = nil
	x, y, z := reflect.ValueOf(prev), reflect.ValueOf(after), reflect.ValueOf(&now).Elem()
	for j := 0; j < x.NumField(); j++ {
		if !reflect.DeepEqual(x.Field(j).Interface(), y.Field(j).Interface()) {
			if !reflect.DeepEqual(z.Field(j).Interface(), y.Field(j).Interface()) {
				return ErrStale
			}
			z.Field(j).Set(x.Field(j))
		}
	}
	now.Objects = objects
	return s.Append(now, fmt.Sprintf("Отмена изменений версии %d", n), "")
}
