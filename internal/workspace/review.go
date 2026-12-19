package workspace

import (
	"github.com/google/uuid"
)

// Submitted revisions are immutable. Subsequent edits do not change what the
// moderator reviewed. A submission does not expose a user's other drafts.
type Review struct {
	ID    string `json:"id"`
	Owner string `json:"owner"`
	Draft Draft  `json:"draft"`
}

func (s *State) Submit(owner string, base, version int) error {
	d, ok := s.Drafts[owner]
	if !ok || d.Base != base || d.Version != version || s.Current().Number != base {
		return ErrStale
	}
	for _, r := range s.Reviews {
		if r.Owner == owner && r.Draft.Version == version {
			return nil
		}
	}
	s.Reviews = append(s.Reviews, Review{uuid.NewString(), owner, d})
	return nil
}
func (s *State) Take(id, moderator string, base int) error {
	if _, busy := s.Drafts[moderator]; busy || s.Current().Number != base {
		return ErrStale
	}
	for i, r := range s.Reviews {
		if r.ID != id {
			continue
		}
		if r.Draft.Base != base {
			return ErrStale
		}
		d := r.Draft
		d.Version = 1
		s.Drafts[moderator] = d
		s.Reviews = append(s.Reviews[:i], s.Reviews[i+1:]...)
		return nil
	}
	return ErrMissing
}
