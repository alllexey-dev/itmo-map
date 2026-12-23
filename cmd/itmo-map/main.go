package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"reflect"
	"regexp"
	"syscall"
	"time"

	"github.com/alllexey-dev/itmo-map/internal/access"
	"github.com/alllexey-dev/itmo-map/internal/demo"
	"github.com/alllexey-dev/itmo-map/internal/httpapi"
	"github.com/alllexey-dev/itmo-map/internal/importer"
	"github.com/alllexey-dev/itmo-map/internal/plan"
	"github.com/alllexey-dev/itmo-map/internal/workspace"
)

func main() {
	if err := run(); err != nil {
		// Connection errors can contain credentials. Do not dump the DSN.
		log.Fatal(err)
	}
}
func value(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}
func run() error {
	if len(os.Args) < 2 {
		return errors.New("usage: itmo-map serve|import|put|rebuild|withdraw [flags]")
	}
	command := os.Args[1]
	flags := flag.NewFlagSet(command, flag.ContinueOnError)
	demoMode := flags.Bool("demo", false, "local loopback only, synthetic administrator")
	addr := flags.String("addr", "127.0.0.1:8743", "listen address")
	path := flags.String("path", "", "permitted archive or web tree; put: JSON list of objects")
	modes := flags.String("modes", "", "JSON map of import modes")
	note := flags.String("note", "", "put: what changed, for the history")
	var meta plan.Building
	flags.StringVar(&meta.ID, "id", "", "stable internal building ID")
	flags.StringVar(&meta.Name, "name", "", "building name")
	flags.StringVar(&meta.Source, "source", "", "ITMO building number")
	flags.Float64Var(&meta.Lat, "lat", 0, "origin latitude")
	flags.Float64Var(&meta.Lon, "lon", 0, "origin longitude")
	flags.Float64Var(&meta.Bearing, "bearing", 0, "camera bearing")
	if err := flags.Parse(os.Args[2:]); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return errors.New("unexpected arguments")
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	root := value("MAP_OUTPUT", ".local/mirror/app/v2")
	db, err := workspace.Open(ctx, os.Getenv("DATABASE_URL"), root)
	if err != nil {
		return errors.New("cannot open storage; check DATABASE_URL, connectivity and schema privileges")
	}
	defer db.Close()
	if command == "import" || command == "put" || command == "withdraw" {
		if !regexp.MustCompile("^[A-Za-z0-9_-]{1,80}$").MatchString(meta.ID) || meta.ID == "demo" {
			return errors.New("provide a stable non-demo building -id")
		}
	}
	switch command {
	case "rebuild":
		return db.Rebuild(ctx)
	case "withdraw":
		return db.Withdraw(ctx, meta.ID)
	case "put":
		raw, err := os.ReadFile(*path)
		if err != nil {
			return err
		}
		var objects []plan.Object
		if err = json.Unmarshal(raw, &objects); err != nil {
			return err
		}
		return db.Change(ctx, meta.ID, true, func(v *workspace.State) error { return v.Put(objects, *note) })
	case "import":
		rules := map[string]string{}
		if *modes != "" {
			raw, err := os.ReadFile(*modes)
			if err != nil {
				return err
			}
			if err = json.Unmarshal(raw, &rules); err != nil {
				return err
			}
		}
		return ingest(ctx, db, *path, meta, rules)
	case "serve":
	default:
		return errors.New("unknown command")
	}
	g := &access.Gate{Origin: value("WIDGETS_ORIGIN", "https://widgets.alllexey.dev"), ClientID: value("WIDGETS_CLIENT_ID", "itmo-map"), Demo: *demoMode, Site: os.Getenv("MAP_ACCESS") == "site", Secret: os.Getenv("MAP_SITE_SECRET")}
	if err = json.Unmarshal([]byte(value("MAP_ROLES", "{}")), &g.Roles); err != nil {
		return errors.New("MAP_ROLES must be a JSON object")
	}
	if err = g.Validate(); err != nil {
		return err
	}
	if *demoMode {
		if !regexp.MustCompile("^127[.]0[.]0[.]1:[0-9]+$").MatchString(*addr) {
			return errors.New("demo requires IPv4 loopback")
		}
		err = db.Change(ctx, "demo", false, func(v *workspace.State) error {
			if v.Current().Number != 0 {
				return nil
			}
			return v.Append(demo.Building(), "Учебный пример", "")
		})
		if err != nil {
			return err
		}
	}
	if err = db.Rebuild(ctx); err != nil {
		return err
	}
	dist := value("MAP_UI", "ui/dist")
	if _, err = os.Stat(filepath.Join(dist, "index.html")); err != nil {
		return errors.New("build the UI first: make ui")
	}
	app := httpapi.Server{Gate: g, Store: db, Root: root, Dist: dist}
	server := http.Server{Addr: *addr, Handler: app.Handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 45 * time.Second, WriteTimeout: 90 * time.Second, IdleTimeout: 60 * time.Second}
	done := make(chan struct{})
	go func() {
		<-ctx.Done()
		shutdown, stop := context.WithTimeout(context.Background(), 15*time.Second)
		defer stop()
		_ = server.Shutdown(shutdown)
		close(done)
	}()
	log.Printf("map listening on %s (local demo: %t)", *addr, *demoMode)
	err = server.ListenAndServe()
	if !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	<-done
	return nil
}
func ingest(ctx context.Context, db *workspace.Store, path string, meta plan.Building, modes map[string]string) error {
	prior, e := db.Get(ctx, meta.ID)
	if e != nil && !errors.Is(e, workspace.ErrMissing) {
		return e
	}
	if prior.Withdrawn {
		return workspace.ErrWithdrawn
	}
	var base plan.Building
	if prior.Source != nil {
		base = *prior.Source
		meta.Lat = base.Lat
		meta.Lon = base.Lon
	}
	incoming, e := importer.Read(path, meta)
	if e != nil {
		return e
	}
	hash := importer.Fingerprint(incoming)
	if prior.Quarantine[hash] {
		return errors.New("source revision quarantined after rollback")
	}
	current := prior.Current()
	next, src, conflicts, e := importer.Merge(base, current.Plan, incoming, modes)
	if e != nil {
		return e
	}
	log.Printf("import %s: %d objects, %d conflicts held for review", meta.ID, len(next.Objects), len(conflicts))
	return db.Change(ctx, meta.ID, true, func(v *workspace.State) error {
		if v.Current().Number != current.Number || !reflect.DeepEqual(v.Source, prior.Source) {
			return workspace.ErrStale
		}
		v.Conflicts, e = json.Marshal(conflicts)
		if e != nil {
			return e
		}
		v.Source = &src
		if reflect.DeepEqual(next, current.Plan) {
			return nil
		}
		return v.Append(next, fmt.Sprintf("Импорт ИТМО · %d объектов", len(next.Objects)), hash)
	})
}
