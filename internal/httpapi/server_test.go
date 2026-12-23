package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/alllexey-dev/itmo-map/internal/access"
	"github.com/alllexey-dev/itmo-map/internal/demo"
	"github.com/alllexey-dev/itmo-map/internal/httpapi"
	"github.com/alllexey-dev/itmo-map/internal/plan"
	"github.com/alllexey-dev/itmo-map/internal/publish"
	"github.com/alllexey-dev/itmo-map/internal/workspace"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func req(t *testing.T, h http.Handler, path string, body any, cookie *http.Cookie, want int) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	method := "GET"
	if body != nil {
		method = "POST"
		if e := json.NewEncoder(&buf).Encode(body); e != nil {
			t.Fatal(e)
		}
	}
	r := httptest.NewRequest(method, "http://127.0.0.1:8743"+path, &buf)
	r.Header.Set("X-Map-Request", "1")
	r.RemoteAddr = "127.0.0.1:40000"
	if cookie != nil {
		r.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != want {
		t.Fatalf("%s: got %d expected %d: %.300s", path, w.Code, want, w.Body.String())
	}
	return w
}
func TestRequiresSessionOnEveryPlanRead(t *testing.T) {
	h := httpapi.Server{Gate: &access.Gate{}}.Handler()
	for _, p := range []string{"/api/me", "/api/work/demo", "/api/work/demo/plan/x", "/app/v2/manifest.json", "/app/v2/files/" + strings.Repeat("a", 64) + ".json"} {
		req(t, h, p, nil, nil, 401)
	}
	req(t, h, "/api/work/demo", map[string]string{"action": "publish"}, nil, 401)
	r := httptest.NewRequest("POST", "/api/login", nil)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatalf("missing mutation header: %d", w.Code)
	}
}
func TestServiceOfTheSite(t *testing.T) {
	root := t.TempDir()
	if e := os.WriteFile(filepath.Join(root, "manifest.json"), []byte("{}"), 0o600); e != nil {
		t.Fatal(e)
	}
	ask := func(secret, path string, headers map[string]string, want int) string {
		t.Helper()
		h := httpapi.Server{Gate: &access.Gate{Site: true, Secret: secret}, Root: root}.Handler()
		r := httptest.NewRequest("GET", "http://map.test"+path, nil)
		for name, v := range headers {
			r.Header.Set(name, v)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %v: got %d expected %d", path, headers, w.Code, want)
		}
		return w.Body.String()
	}
	editor := map[string]string{"X-IW-Secret": "s", "X-IW-User": "123", "X-IW-Role": "editor"}
	if got := ask("s", "/api/me", editor, 200); !strings.Contains(got, `"role":"editor"`) {
		t.Fatal(got)
	}
	for name, c := range map[string]struct {
		secret  string
		headers map[string]string
	}{
		"nobody":       {"s", nil},
		"no secret":    {"s", map[string]string{"X-IW-User": "123", "X-IW-Role": "admin"}},
		"wrong secret": {"s", map[string]string{"X-IW-Secret": "x", "X-IW-User": "123", "X-IW-Role": "admin"}},
		"unset secret": {"", map[string]string{"X-IW-Secret": "", "X-IW-User": "123", "X-IW-Role": "admin"}},
		"no role":      {"s", map[string]string{"X-IW-Secret": "s", "X-IW-User": "123"}},
		"unknown role": {"s", map[string]string{"X-IW-Secret": "s", "X-IW-User": "123", "X-IW-Role": "owner"}},
		"no user":      {"s", map[string]string{"X-IW-Secret": "s", "X-IW-Role": "admin"}},
	} {
		if got := ask(c.secret, "/api/me", c.headers, 200); !strings.Contains(got, `"role":"viewer"`) {
			t.Fatalf("%s: %s", name, got)
		}
		ask(c.secret, "/api/work/demo", c.headers, 403)
		ask(c.secret, "/api/work/demo/plan/x", c.headers, 403)
		ask(c.secret, "/app/v2/manifest.json", c.headers, 200)
	}
	h := httpapi.Server{Gate: &access.Gate{Site: true, Secret: "s"}, Root: root}.Handler()
	name := strings.Repeat("a", 64) + ".json"
	if e := os.MkdirAll(filepath.Join(root, "files"), 0o755); e != nil {
		t.Fatal(e)
	}
	if e := os.WriteFile(filepath.Join(root, "files", name), []byte("{}"), 0o600); e != nil {
		t.Fatal(e)
	}
	for path, want := range map[string]bool{"/app/v2/files/" + name: true, "/app/v2/manifest.json": false, "/api/me": false} {
		if got := req(t, h, path, nil, nil, 200).Header().Get("Cache-Control"); strings.Contains(got, "immutable") != want {
			t.Fatalf("%s: %q", path, got)
		}
	}
	missing := req(t, h, "/app/v2/files/"+strings.Repeat("b", 64)+".json", nil, nil, 404)
	if got := missing.Header().Get("Cache-Control"); strings.Contains(got, "immutable") {
		t.Fatalf("a missing file is cached: %q", got)
	}
	req(t, h, "/api/work/demo", map[string]string{"action": "publish"}, nil, 403)
	req(t, h, "/api/login", map[string]string{"commitment": strings.Repeat("a", 43)}, nil, 401)
}
func TestServesTheShellWithoutSession(t *testing.T) {
	dist := t.TempDir()
	for name, text := range map[string]string{"index.html": "<!doctype html>", "assets/app.js": "app", "img/icon.webp": "icon", "secret.txt": "no"} {
		path := filepath.Join(dist, filepath.FromSlash(name))
		if e := os.MkdirAll(filepath.Dir(path), 0o755); e != nil {
			t.Fatal(e)
		}
		if e := os.WriteFile(path, []byte(text), 0o600); e != nil {
			t.Fatal(e)
		}
	}
	h := httpapi.Server{Gate: &access.Gate{}, Dist: dist}.Handler()
	for path, want := range map[string]string{"/": "<!doctype html>", "/editor": "<!doctype html>", "/p/1302": "<!doctype html>", "/assets/app.js": "app", "/img/icon.webp": "icon"} {
		if got := req(t, h, path, nil, nil, 200).Body.String(); got != want {
			t.Fatalf("%s: %q", path, got)
		}
	}
	for _, path := range []string{"/secret.txt", "/img/none.webp", "/img/..%2fsecret.txt", "/unknown"} {
		req(t, h, path, nil, nil, 404)
	}
}
func TestIdentityOnlyPairing(t *testing.T) {
	var revoked, wrongClient atomic.Bool
	tok := "iwc_" + strings.Repeat("x", 43)
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/pair/challenges":
			var in struct {
				ClientID string
				Grants   []struct {
					ID       string
					Required bool
				}
			}
			if json.NewDecoder(r.Body).Decode(&in) != nil || in.ClientID != "map" || len(in.Grants) != 1 || in.Grants[0].ID != "identity" || !in.Grants[0].Required {
				t.Error("wrong grants")
			}
			io.WriteString(w, `{"data":{"code":"EXAMPLE","claimSecret":"private-claim","challengeId":"cid"}}`)
		case "/api/pair/challenges/cid/claim":
			data, _ := io.ReadAll(r.Body)
			if !bytes.Contains(data, []byte("private-claim")) {
				t.Error("missing secret")
			}
			fmt.Fprintf(w, `{"data":{"status":"CLAIMED","token":%q}}`, tok)
		case "/api/client/me":
			if revoked.Load() || r.Header.Get("Authorization") != "Bearer "+tok {
				http.Error(w, "expired", 401)
				return
			}
			id := "map"
			if wrongClient.Load() {
				id = "another"
			}
			fmt.Fprintf(w, `{"data":{"isu":123,"connection":{"clientId":%q,"identity":true}}}`, id)
		case "/api/client/self":
			revoked.Store(true)
			io.WriteString(w, `{}`)
		default:
			t.Error("unexpected provider request")
			http.NotFound(w, r)
		}
	}))
	defer provider.Close()
	g := &access.Gate{Origin: provider.URL, ClientID: "map"}
	h := httpapi.Server{Gate: g}.Handler()
	start := req(t, h, "/api/login", map[string]string{"commitment": strings.Repeat("a", 43)}, nil, 200)
	if strings.Contains(start.Body.String(), "private-claim") {
		t.Fatal("secret leaked")
	}
	p := start.Result().Cookies()[0]
	req(t, h, "/api/claim", struct{}{}, nil, 401)
	claim := req(t, h, "/api/claim", struct{}{}, p, 200)
	req(t, h, "/api/claim", struct{}{}, p, 401)
	c := claim.Result().Cookies()[1]
	if !c.Secure || !c.HttpOnly || c.SameSite != http.SameSiteStrictMode || strings.Contains(claim.Body.String(), tok) {
		t.Fatal("incorrect cookie or token exposure")
	}
	req(t, h, "/api/me", nil, c, 200)
	req(t, h, "/api/work/demo", nil, c, 403)
	wrongClient.Store(true)
	req(t, h, "/api/me", nil, c, 401)
	wrongClient.Store(false)
	req(t, h, "/api/logout", struct{}{}, c, 200)
	req(t, h, "/api/me", nil, c, 401)
}

func TestPublishLifecycle(t *testing.T) {
	url := os.Getenv("MAP_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set MAP_TEST_DATABASE_URL for isolated integration schema")
	}
	ctx := context.Background()
	schema := "test_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	conn, e := pgx.Connect(ctx, url)
	if e != nil {
		t.Fatal(e)
	}
	defer conn.Close(ctx)
	if _, e = conn.Exec(ctx, "create schema "+schema); e != nil {
		t.Fatal(e)
	}
	defer conn.Exec(ctx, "drop schema "+schema+" cascade")
	// The table as it was made before its state became json: opening the store converts it and keeps the plans.
	old := schema + ".map_buildings"
	if _, e = conn.Exec(ctx, "create table "+old+" (id text primary key, state jsonb not null); insert into "+old+` values ('old', '{"withdrawn":true}')`); e != nil {
		t.Fatal(e)
	}
	delim := "?"
	if strings.Contains(url, "?") {
		delim = "&"
	}
	root := t.TempDir()
	db, e := workspace.Open(ctx, url+delim+"search_path="+schema, root)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	var kind string
	if e = conn.QueryRow(ctx, "select pg_typeof(state)::text from "+old).Scan(&kind); e != nil || kind != "json" {
		t.Fatal(kind, e)
	}
	if v, e := db.Get(ctx, "old"); e != nil || !v.Withdrawn {
		t.Fatal("plans lost", e)
	}
	b := demo.Building()
	b.Templates = map[string]plan.Template{"private": {Name: "private-draft-only"}}
	if e = db.Change(ctx, b.ID, true, func(v *workspace.State) error { return v.Append(b, "first", "") }); e != nil {
		t.Fatal(e)
	}
	h := httpapi.Server{Gate: &access.Gate{Demo: true}, Store: db, Root: root}.Handler()
	const path = "/api/work/demo"
	type delta struct {
		Plan    plan.Delta `json:"plan"`
		Base    int        `json:"base"`
		Version int        `json:"version"`
		Over    string     `json:"over"`
	}
	ask := func() (delta, plan.Building) {
		var w struct{ Draft delta }
		if e = json.Unmarshal(req(t, h, path, nil, nil, 200).Body.Bytes(), &w); e != nil {
			t.Fatal(e)
		}
		var current plan.Building
		r := req(t, h, path+"/plan/"+w.Draft.Over, nil, nil, 200)
		if got := r.Header().Get("Cache-Control"); got != "private, max-age=31536000, immutable" {
			t.Fatalf("published plan: %q", got)
		}
		if e = json.Unmarshal(r.Body.Bytes(), &current); e != nil {
			t.Fatal(e)
		}
		return w.Draft, current
	}
	get := func() workspace.Draft {
		d, current := ask()
		b, err := d.Plan.Apply(current)
		if err != nil {
			t.Fatal(err)
		}
		return workspace.Draft{Plan: b, Base: d.Base, Version: d.Version}
	}
	read := func() publish.Entry {
		var m publish.Manifest
		raw := req(t, h, "/app/v2/manifest.json", nil, nil, 200)
		if e = json.Unmarshal(raw.Body.Bytes(), &m); e != nil || len(m.Buildings) != 1 {
			t.Fatalf("manifest %v %v", m, e)
		}
		return m.Buildings[0]
	}
	first := read()
	d := get()
	d.Plan.Objects = append(d.Plan.Objects, plan.Object{ID: "new", Name: "Test", Kind: "desk", Level: 2, Point: plan.Point{X: 3, Y: 3}, Props: map[string]string{"private": "not-for-public"}})
	save := map[string]any{"action": "save", "draft": d}
	req(t, h, path, save, nil, 200)
	req(t, h, path, save, nil, 409)
	if read().Revision != 1 || get().Version != 1 {
		t.Fatal("save must not publish")
	}
	stale := req(t, h, path+"/plan/"+strings.Repeat("a", 64), nil, nil, 409)
	if got := stale.Header().Get("Cache-Control"); strings.Contains(got, "immutable") {
		t.Fatalf("a refused plan is cached: %q", got)
	}
	// The next save sends only what differs from the published plan.
	edit, current := ask()
	if len(edit.Plan.Objects) != 2 {
		t.Fatalf("one new object takes %d items", len(edit.Plan.Objects))
	}
	want := get().Plan
	want.Name = "Renamed"
	if edit.Plan, e = plan.Since(current, want); e != nil {
		t.Fatal(e)
	}
	wrong := edit
	wrong.Over = strings.Repeat("a", 64)
	req(t, h, path, map[string]any{"action": "save", "draft": wrong}, nil, 409)
	wrong = edit
	wrong.Over = ""
	req(t, h, path, map[string]any{"action": "save", "draft": wrong}, nil, 422)
	req(t, h, path, map[string]any{"action": "save", "draft": edit}, nil, 200)
	if got := get(); got.Version != 2 || !reflect.DeepEqual(got.Plan, want) {
		t.Fatalf("saved by difference: version %d", got.Version)
	}
	release := map[string]any{"action": "publish", "version": 2, "base": 1, "confirm": true}
	req(t, h, path, release, nil, 200)
	req(t, h, path, release, nil, 409)
	second := read()
	if second.Revision != 2 || first.Files["plan"] != second.Files["plan"] || first.Files["objects"] == second.Files["objects"] {
		t.Fatal("asset reuse or version")
	}
	raw := req(t, h, "/app/v2/"+second.Files["objects"].File, nil, nil, 200).Body.String()
	if strings.Contains(raw, "not-for-public") || strings.Contains(raw, "private-draft-only") || !strings.Contains(raw, `"id":"new"`) {
		t.Fatal("incorrect public projection")
	}
	if s, err := os.Stat(filepath.Join(root, second.Files["objects"].File)); err != nil || s.Size() != int64(len(raw)) {
		t.Fatal("static asset")
	}
	req(t, h, path, map[string]any{"action": "rollback", "to": 1, "base": 2, "confirm": true}, nil, 200)
	if read().Files["objects"] != first.Files["objects"] {
		t.Fatal("rollback")
	}
	if err := db.Withdraw(ctx, b.ID); err != nil {
		t.Fatal(err)
	}
	req(t, h, "/app/v2/"+first.Files["objects"].File, nil, nil, 404)
	req(t, h, "/app/v2/"+second.Files["objects"].File, nil, nil, 404)
	req(t, h, path, nil, nil, 410)
	if err := db.Change(ctx, b.ID, true, func(v *workspace.State) error { return v.Append(b, "bad", "") }); err != workspace.ErrWithdrawn {
		t.Fatal("resurrection")
	}
}
