# itmo-map

A desktop editor, static publisher and signed-in web viewer for ITMO.Widgets campus maps. Independent student project, not an official ITMO service. The source is public; no university plans, credentials or student records are distributed here.

[Product spec](https://github.com/alllexey-dev/ITMO.Widgets/issues/814) | [Architecture](docs/architecture.md) | [Import](internal/importer/README.md) | [v2 format](schema/README.md) | [Viewer and routing](ui/src/viewer/README.md)

## Local demo

Requires Go 1.26+, Node 24+, npm, Docker Compose v2+, Make and OpenSSL. Run from the repository root:

```sh
make dev
```

Open [the viewer](http://127.0.0.1:8743/) or [Studio](http://127.0.0.1:8743/editor?building=demo). The loopback-only demo grants a synthetic administrator role and creates a fictional two-floor building. Do not expose demo mode through a reverse proxy or point it at a production database. PostgreSQL listens on 127.0.0.1:55842. Keep the generated local DB configuration with its volume. Stop the app with Ctrl+C, then run make stop to stop PostgreSQL without deleting its data.

## Walk through the first release

1. Open Studio. In room 1302 choose a desk, move it and see the attached seats follow. Use the object palette to place a socket. Try snapping, duplication, undo, collapsing panels and a student preview.
2. Open Места and choose seat 7. Check the target, detach and reconfirm it. Demo category 1262 uses invented targets 1 to 14. Do not reuse these as production mappings. A decorative chair has no binding.
3. Wait for Черновик сохранён. Reload the editor and verify the change persisted. Open the viewer in another tab: it still has the previous publication. Check the publication summary and confirm. Refresh the viewer, search for 1302 and inspect the new placement.
4. Route from the entrance on floor 2 to seat 7 on floor 3. Compare stairs and lift. Directions end at the room entrance and highlight the seat. A test closure can be added from Маршруты. This is not a real-world accessibility assessment.
5. In История reverse a change or roll back the building. When the Go process is stopped the generated files remain on disk. Inspect the manifest and verify the referenced hashes. The local demo never calls the real booking system.

The editor supports JSON transfer of layouts and templates. Live catalog reconciliation and bookings are native app responsibilities. An operator must verify the physical seat layout and real category/target IDs before any real seat publication. No live campus assets are downloaded on startup.

## Checks

```sh
make db
make build
make check
make test
```

The last command runs integration tests against an isolated schema in local PostgreSQL. CI uses MAP_TEST_DATABASE_URL for the same flow. No live sign-in or booking is needed.

## Signed-in web viewer

Run the binary without --demo behind an HTTPS endpoint. Register a dedicated public app client (kind app, not web) in ITMO.Widgets with required identity only, no service scopes and no ITMO grants. The backend must support identity. Confirm on a phone through ITMO.Widgets. This authenticates the account, not current student status. Test with an isolated provider before enabling real users. The map does not register clients or modify the Widgets backend.

| Setting | Meaning |
| --- | --- |
| DATABASE_URL | Required PostgreSQL DSN, provided outside Git |
| MAP_OUTPUT | Dedicated output directory, default .local/mirror/app/v2 |
| MAP_UI | Built frontend, default ui/dist |
| WIDGETS_ORIGIN | HTTPS Widgets origin without trailing slash, default https://widgets.alllexey.dev |
| WIDGETS_CLIENT_ID | Registered identity-only app, default itmo-map |
| MAP_ROLES | Server-side JSON dictionary of ISU strings to editor, moderator or admin; absent entries are viewers |

```sh
./bin/itmo-map serve -addr 127.0.0.1:8743
```

Keep the output root outside the UI directory. Route /api and /app/v2 through the authenticated process, not a static alias. Disable credential logging, apply rate limits at the edge, and do not forward third-party credentials. A pre-existing public native mirror is a separate delivery channel. Use separate databases and output directories for environments.

## Operations

Use the [local import guide](internal/importer/README.md) for a permitted snapshot. The command imports one building and publishes safe changes. No credentials or real data belong in the repository. Use rebuild to regenerate the mirror from the current database. The withdraw operation takes a stable building ID, permanently tombstones it, removes its stored revisions and prunes unreferenced files. Only use it on an explicit takedown after operator review. It is not a routine rollback.
