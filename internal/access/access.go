// Package access pairs a browser with ITMO.Widgets. No ITMO refresh tokens,
// client assertions or browser-provided user ids are accepted by the map.
package access

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const cookieName = "__Host-map"
const pendingName = "__Host-map-pair"

var commitment = regexp.MustCompile("^[A-Za-z0-9_-]{43}$")
var token = regexp.MustCompile("^iwc_[A-Za-z0-9_-]{43}$")
var ErrLogin = errors.New("Подтвердите вход в ITMO.Widgets")
var ErrProvider = errors.New("Вход временно недоступен")

type Actor struct {
	ID   string `json:"-"`
	Role string `json:"role"`
	Demo bool   `json:"demo"`
}

func (a Actor) CanEdit() bool    { return a.Role == "editor" || a.CanPublish() }
func (a Actor) CanPublish() bool { return a.Role == "moderator" || a.Role == "admin" }

type pending struct {
	ChallengeID, ClaimSecret, Code string
	Deadline                       time.Time
}
type Gate struct {
	Demo bool
	// Site: the map is a public service of the ITMO.Widgets site. Its proxy names the visitor in X-IW-*
	// headers and proves itself with Secret; everybody else reads as an anonymous viewer.
	Site     bool
	Secret   string
	Origin   string
	ClientID string
	Roles    map[string]string
	mu       sync.Mutex
	attempts map[string]pending
}

func (g *Gate) Validate() error {
	if g.Demo && g.Site {
		return errors.New("demo cannot be a service of the site")
	}
	if g.Demo || g.Site {
		return nil
	}
	u, e := url.Parse(g.Origin)
	if e != nil || u.Scheme != "https" || u.Host == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || g.ClientID == "" {
		return errors.New("need HTTPS Widgets origin without path and registered client ID")
	}
	for id, role := range g.Roles {
		n, e := strconv.Atoi(id)
		if e != nil || n <= 0 || !(Actor{Role: role}).CanEdit() {
			return errors.New("invalid MAP_ROLES entry")
		}
	}
	return nil
}

var client = &http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func (g *Gate) call(ctx context.Context, method, path, credential string, body, into any) error {
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			return ErrProvider
		}
	}
	req, e := http.NewRequestWithContext(ctx, method, g.Origin+path, &buf)
	if e != nil {
		return ErrProvider
	}
	if credential != "" {
		req.Header.Set("Authorization", "Bearer "+credential)
	}
	req.Header.Set("Content-Type", "application/json")
	res, e := client.Do(req)
	if e != nil {
		return ErrProvider
	}
	defer res.Body.Close()
	if res.StatusCode == 401 || res.StatusCode == 403 || res.StatusCode == 404 {
		return ErrLogin
	}
	if res.StatusCode/100 != 2 {
		return ErrProvider
	}
	if into == nil {
		return nil
	}
	var envelope struct {
		Data json.RawMessage `json:"data"`
	}
	if json.NewDecoder(io.LimitReader(res.Body, 128<<10)).Decode(&envelope) != nil || json.Unmarshal(envelope.Data, into) != nil {
		return ErrProvider
	}
	return nil
}
func get(r *http.Request, name string) string {
	c, e := r.Cookie(name)
	if e != nil {
		return ""
	}
	return c.Value
}
func put(w http.ResponseWriter, name, value string, seconds int) {
	http.SetCookie(w, &http.Cookie{Name: name, Value: value, Path: "/", Secure: true, HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: seconds})
}
func (g *Gate) Start(ctx context.Context, w http.ResponseWriter, key string) (map[string]string, error) {
	if g.Demo || g.Site || !commitment.MatchString(key) {
		return nil, ErrLogin
	}
	g.mu.Lock()
	if g.attempts == nil {
		g.attempts = map[string]pending{}
	}
	for id, p := range g.attempts {
		if time.Now().After(p.Deadline) {
			delete(g.attempts, id)
		}
	}
	full := len(g.attempts) >= 512
	g.mu.Unlock()
	if full {
		return nil, ErrProvider
	}
	var p pending
	err := g.call(ctx, "POST", "/api/pair/challenges", "", map[string]any{"kind": "CONNECT", "clientId": g.ClientID, "keyCommitment": key, "name": "ITMO Map", "platform": "web", "grants": []map[string]any{{"id": "identity", "required": true}}}, &p)
	if err != nil {
		return nil, err
	}
	if p.Code == "" || p.ClaimSecret == "" || p.ChallengeID == "" {
		return nil, ErrProvider
	}
	id := rand.Text()
	p.Deadline = time.Now().Add(11 * time.Minute)
	g.mu.Lock()
	g.attempts[id] = p
	g.mu.Unlock()
	put(w, pendingName, id, 660)
	return map[string]string{"code": p.Code, "origin": g.Origin}, nil
}
func (g *Gate) Claim(w http.ResponseWriter, r *http.Request) (string, error) {
	id := get(r, pendingName)
	g.mu.Lock()
	p, ok := g.attempts[id]
	g.mu.Unlock()
	if !ok || time.Now().After(p.Deadline) || g.Demo {
		return "", ErrLogin
	}
	var data struct{ Status, Token string }
	err := g.call(r.Context(), "POST", "/api/pair/challenges/"+url.PathEscape(p.ChallengeID)+"/claim", "", map[string]string{"claimSecret": p.ClaimSecret}, &data)
	if err != nil {
		return "", err
	}
	if data.Status == "PENDING" || data.Status == "OPENED" {
		return data.Status, nil
	}
	if data.Status != "CLAIMED" || !token.MatchString(data.Token) {
		return "", ErrProvider
	}
	g.mu.Lock()
	delete(g.attempts, id)
	g.mu.Unlock()
	if _, err := g.identify(r.Context(), data.Token); err != nil {
		return "", err
	}
	put(w, pendingName, "", -1)
	put(w, cookieName, data.Token, 86400*7)
	return data.Status, nil
}
func (g *Gate) identify(ctx context.Context, t string) (Actor, error) {
	if !token.MatchString(t) {
		return Actor{}, ErrLogin
	}
	var me struct {
		ISU        int
		Connection struct {
			ClientID   string
			Identity   bool
			RevokedAt  *string
			ItmoGrants []string
			Scopes     []struct{ Granted bool }
		}
	}
	err := g.call(ctx, "GET", "/api/client/me", t, nil, &me)
	if err != nil {
		return Actor{}, err
	}
	c := me.Connection
	if me.ISU <= 0 || c.ClientID != g.ClientID || !c.Identity || c.RevokedAt != nil || len(c.ItmoGrants) != 0 {
		return Actor{}, ErrLogin
	}
	for _, s := range c.Scopes {
		if s.Granted {
			return Actor{}, ErrLogin
		}
	}
	id := fmt.Sprint(me.ISU)
	role := g.Roles[id]
	if role == "" {
		role = "viewer"
	}
	return Actor{ID: id, Role: role}, nil
}

// visitor reads the proxy's answer. Without the right secret, a user or a known role it is a viewer.
func (g *Gate) visitor(r *http.Request) Actor {
	viewer := Actor{Role: "viewer"}
	if g.Secret == "" || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-IW-Secret")), []byte(g.Secret)) != 1 {
		return viewer
	}
	n, e := strconv.Atoi(r.Header.Get("X-IW-User"))
	named := Actor{ID: strconv.Itoa(n), Role: r.Header.Get("X-IW-Role")}
	if e != nil || n <= 0 || !named.CanEdit() {
		return viewer
	}
	return named
}
func (g *Gate) Current(r *http.Request) (Actor, error) {
	if g.Demo {
		return Actor{ID: "local", Role: "admin", Demo: true}, nil
	}
	if g.Site {
		return g.visitor(r), nil
	}
	return g.identify(r.Context(), get(r, cookieName))
}
func (g *Gate) Logout(w http.ResponseWriter, r *http.Request) error {
	t := get(r, cookieName)
	put(w, cookieName, "", -1)
	put(w, pendingName, "", -1)
	if !g.Demo && !g.Site && strings.HasPrefix(t, "iwc_") {
		if _, e := g.identify(r.Context(), t); e != nil {
			return e
		}
		return g.call(r.Context(), "DELETE", "/api/client/self", t, nil, nil)
	}
	return nil
}
