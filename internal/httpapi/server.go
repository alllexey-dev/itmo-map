// Package httpapi serves an authenticated viewer and private authoring endpoints.
// Serving a login shell is not permission to read the map assets.
package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/alllexey-dev/itmo-map/internal/access"
	"github.com/alllexey-dev/itmo-map/internal/plan"
	"github.com/alllexey-dev/itmo-map/internal/workspace"
)

type Server struct {
	Gate       *access.Gate
	Store      *workspace.Store
	Dist, Root string
}

var file = regexp.MustCompile("^([0-9a-f]{64})[.]json$")

func send(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, e error) {
	code := 500
	switch {
	case errors.Is(e, access.ErrLogin):
		code = 401
	case errors.Is(e, workspace.ErrForbidden):
		code = 403
	case errors.Is(e, workspace.ErrMissing):
		code = 404
	case errors.Is(e, workspace.ErrStale):
		code = 409
	case errors.Is(e, workspace.ErrWithdrawn):
		code = 410
	case errors.Is(e, workspace.ErrInvalid):
		code = 422
	case errors.Is(e, access.ErrProvider):
		code = 503
	default:
		log.Printf("operation failed: %T", e)
		e = errors.New("Не удалось выполнить операцию. Обновите страницу.")
	}
	send(w, code, map[string]string{"error": e.Error()})
}
func body(w http.ResponseWriter, r *http.Request, target any) bool {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32<<20))
	d.DisallowUnknownFields()
	if d.Decode(target) != nil || d.Decode(&struct{}{}) != io.EOF {
		send(w, 400, map[string]string{"error": "Проверьте формат запроса"})
		return false
	}
	return true
}
func (s Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { send(w, 200, map[string]string{"status": "ok"}) })
	mux.HandleFunc("POST /api/login", func(w http.ResponseWriter, r *http.Request) {
		var req struct{ Commitment string }
		if !body(w, r, &req) {
			return
		}
		v, e := s.Gate.Start(r.Context(), w, req.Commitment)
		if e != nil {
			fail(w, e)
			return
		}
		send(w, 200, v)
	})
	mux.HandleFunc("POST /api/claim", func(w http.ResponseWriter, r *http.Request) {
		v, e := s.Gate.Claim(w, r)
		if e != nil {
			fail(w, e)
			return
		}
		send(w, 200, map[string]string{"status": v})
	})
	mux.HandleFunc("POST /api/logout", func(w http.ResponseWriter, r *http.Request) {
		if e := s.Gate.Logout(w, r); e != nil {
			fail(w, e)
			return
		}
		send(w, 200, true)
	})
	secure := func(pattern string, edit bool, fn func(http.ResponseWriter, *http.Request, access.Actor)) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			a, e := s.Gate.Current(r)
			if e != nil {
				fail(w, e)
				return
			}
			if edit && !a.CanEdit() {
				fail(w, workspace.ErrForbidden)
				return
			}
			fn(w, r, a)
		})
	}
	secure("GET /api/me", false, func(w http.ResponseWriter, r *http.Request, a access.Actor) { send(w, 200, a) })
	secure("GET /app/v2/manifest.json", false, func(w http.ResponseWriter, r *http.Request, a access.Actor) {
		http.ServeFile(w, r, filepath.Join(s.Root, "manifest.json"))
	})
	secure("GET /app/v2/files/{name}", false, func(w http.ResponseWriter, r *http.Request, a access.Actor) {
		name := r.PathValue("name")
		if !file.MatchString(name) {
			http.NotFound(w, r)
			return
		}
		http.ServeFile(w, r, filepath.Join(s.Root, "files", name))
	})
	secure("GET /api/work/{id}", true, s.work)
	secure("POST /api/work/{id}", true, s.update)
	// The shell of the page and its icon show nothing of the plans.
	for _, dir := range []string{"assets", "img"} {
		mux.Handle("GET /"+dir+"/", http.StripPrefix("/"+dir+"/", http.FileServer(http.Dir(filepath.Join(s.Dist, dir)))))
	}
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" && r.URL.Path != "/editor" && !strings.HasPrefix(r.URL.Path, "/p/") {
			http.NotFound(w, r)
			return
		}
		http.ServeFile(w, r, filepath.Join(s.Dist, "index.html"))
	})
	policy := http.NewCrossOriginProtection().Handler(mux)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		if strings.HasPrefix(r.URL.Path, "/assets/") || s.Gate.Site && strings.HasPrefix(r.URL.Path, "/app/v2/files/") {
			// The names carry a hash of the content.
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if s.Gate.Demo {
			host, _, _ := net.SplitHostPort(r.Host)
			if host == "" {
				host = r.Host
			}
			addr, _, _ := net.SplitHostPort(r.RemoteAddr)
			if !net.ParseIP(addr).IsLoopback() || !(host == "localhost" || net.ParseIP(host).IsLoopback()) || r.Header.Get("X-Forwarded-For") != "" {
				http.Error(w, "local demo only", 403)
				return
			}
		}
		if r.Method != "GET" && r.Method != "HEAD" && r.Header.Get("X-Map-Request") != "1" {
			http.Error(w, "same-origin application required", 403)
			return
		}
		policy.ServeHTTP(w, r)
	})
}

func (s Server) work(w http.ResponseWriter, r *http.Request, a access.Actor) {
	v, e := s.Store.Get(r.Context(), r.PathValue("id"))
	if e != nil {
		fail(w, e)
		return
	}
	if v.Withdrawn {
		fail(w, workspace.ErrWithdrawn)
		return
	}
	d := v.Draft(a.ID)
	history := []map[string]any{}
	for i := len(v.History) - 1; i >= 0; i-- {
		h := v.History[i]
		history = append(history, map[string]any{"number": h.Number, "when": h.When, "note": h.Note})
	}
	result := map[string]any{"draft": d, "current": v.Current().Plan, "revision": v.Current().Number, "history": history, "source": v.Source, "conflicts": v.Conflicts, "report": plan.Validate(d.Plan)}
	if a.CanPublish() {
		ids := []string{}
		for _, review := range v.Reviews {
			ids = append(ids, review.ID)
		}
		result["reviews"] = ids
	}
	send(w, 200, result)
}

type change struct {
	Request string           `json:"request"`
	Action  string           `json:"action"`
	Draft   *workspace.Draft `json:"draft"`
	Version int              `json:"version"`
	Base    int              `json:"base"`
	To      int              `json:"to"`
	Confirm bool             `json:"confirm"`
	Note    string           `json:"note"`
}

func (s Server) update(w http.ResponseWriter, r *http.Request, a access.Actor) {
	var c change
	if !body(w, r, &c) {
		return
	}
	release := c.Action == "publish" || c.Action == "rollback" || c.Action == "revert"
	if release && (!c.Confirm || !a.CanPublish()) {
		fail(w, workspace.ErrForbidden)
		return
	}
	var out any = true
	e := s.Store.Change(r.Context(), r.PathValue("id"), release, func(v *workspace.State) error {
		if v.Current().Number == 0 {
			return workspace.ErrMissing
		}
		switch c.Action {
		case "submit":
			return v.Submit(a.ID, c.Base, c.Version)
		case "take":
			if !a.CanPublish() {
				return workspace.ErrForbidden
			}
			return v.Take(c.Request, a.ID, c.Base)
		case "save":
			if c.Draft == nil {
				return workspace.ErrInvalid
			}
			d := *c.Draft
			if err := v.Save(a.ID, d, a.Role == "admin"); err != nil {
				return err
			}
			out = map[string]any{"version": d.Version + 1, "report": plan.Validate(d.Plan)}
			return nil
		case "discard":
			d := v.Draft(a.ID)
			if d.Version != c.Version || d.Base != c.Base {
				return workspace.ErrStale
			}
			delete(v.Drafts, a.ID)
			return nil
		case "publish":
			if len(c.Note) > 500 {
				return workspace.ErrInvalid
			}
			return v.Release(a.ID, c.Base, c.Version, c.Note)
		case "rollback":
			return v.Rollback(c.Base, c.To)
		case "revert":
			return v.Revert(c.Base, c.To)
		default:
			return workspace.ErrInvalid
		}
	})
	if e != nil {
		fail(w, e)
		return
	}
	send(w, 200, out)
}
