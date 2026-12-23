// Package workspace serializes release decisions in PostgreSQL. Read-only
// viewers need only the resulting directory, not access to this database.
package workspace

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/alllexey-dev/itmo-map/internal/plan"
	"github.com/alllexey-dev/itmo-map/internal/publish"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Store struct {
	pool *pgxpool.Pool
	root string
}
type Draft struct {
	Plan    plan.Building `json:"plan"`
	Base    int           `json:"base"`
	Version int           `json:"version"`
}
type Revision struct {
	Plan   plan.Building `json:"plan"`
	Number int           `json:"number"`
	When   time.Time     `json:"when"`
	Note   string        `json:"note"`
	Origin string        `json:"origin,omitempty"`
}
type State struct {
	Reviews    []Review         `json:"reviews,omitempty"`
	Source     *plan.Building   `json:"source,omitempty"`
	Drafts     map[string]Draft `json:"drafts"`
	History    []Revision       `json:"history"`
	Withdrawn  bool             `json:"withdrawn"`
	Conflicts  json.RawMessage  `json:"conflicts,omitempty"`
	Quarantine map[string]bool  `json:"quarantine,omitempty"`
}

func (s State) Current() Revision {
	if len(s.History) > 0 {
		return s.History[len(s.History)-1]
	}
	return Revision{}
}

// A state is read and written whole, so it is json: parsing one into jsonb takes PostgreSQL hundreds of megabytes,
// more than its container has. Tables made before that are converted once.
const schema = `CREATE TABLE IF NOT EXISTS map_buildings (id text PRIMARY KEY, state json NOT NULL);
DO $$ BEGIN
	IF (SELECT atttypid = 'jsonb'::regtype FROM pg_attribute WHERE attrelid = 'map_buildings'::regclass AND attname = 'state') THEN
		ALTER TABLE map_buildings ALTER state TYPE json USING state::text::json;
	END IF;
END $$`

func Open(ctx context.Context, url, root string) (*Store, error) {
	if url == "" || root == "" {
		return nil, errors.New("set DATABASE_URL and output root")
	}
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		return nil, err
	}
	if _, err = db.Exec(ctx, schema); err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db, root}, nil
}
func (s *Store) Close() { s.pool.Close() }
func (s *Store) Get(ctx context.Context, id string) (State, error) {
	var state State
	err := s.pool.QueryRow(ctx, "SELECT state FROM map_buildings WHERE id=$1", id).Scan(&state)
	if errors.Is(err, pgx.ErrNoRows) {
		return state, ErrMissing
	}
	return state, err
}

// All mutations of the small editorial dataset share one transaction lock.
// Never hold it while waiting for an upstream download or a browser.
func (s *Store) Change(ctx context.Context, id string, publishAfter bool, fn func(*State) error) error {
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, e := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(134412)"); e != nil {
			return e
		}
		var state State
		err := tx.QueryRow(ctx, "SELECT state FROM map_buildings WHERE id=$1 FOR UPDATE", id).Scan(&state)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if state.Withdrawn {
			return ErrWithdrawn
		}
		if state.Drafts == nil {
			state.Drafts = map[string]Draft{}
		}
		if err = fn(&state); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "INSERT INTO map_buildings VALUES ($1,$2) ON CONFLICT(id) DO UPDATE SET state=excluded.state", id, state)
		return err
	})
	if err == nil && publishAfter {
		// The DB is authoritative. Rebuilding after a crash is idempotent.
		repair, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Minute)
		defer cancel()
		if err = s.Rebuild(repair); err != nil {
			return fmt.Errorf("revision committed; rebuild required: %w", err)
		}
	}
	return err
}
func (s *Store) Rebuild(ctx context.Context) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(134412)"); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, "SELECT id,state->>'withdrawn'='true',state#>'{history,-1}' FROM map_buildings ORDER BY id")
		if err != nil {
			return err
		}
		defer rows.Close()
		var items []publish.Snapshot
		var removed []string
		for rows.Next() {
			var id string
			var gone bool
			var r *Revision
			if err = rows.Scan(&id, &gone, &r); err != nil {
				return err
			}
			if gone {
				removed = append(removed, id)
			} else if r != nil {
				items = append(items, publish.Snapshot{Plan: r.Plan, Revision: r.Number})
			}
		}
		if err = rows.Err(); err != nil {
			return err
		}
		return publish.Write(s.root, items, removed, len(removed) > 0)
	})
}
func (s *Store) Withdraw(ctx context.Context, id string) error {
	return s.Change(ctx, id, true, func(v *State) error {
		if v.Current().Number == 0 && v.Source == nil {
			return ErrMissing
		}
		*v = State{Withdrawn: true}
		return nil
	})
}
