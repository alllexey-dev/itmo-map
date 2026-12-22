# itmo-map

A desktop editor, static publisher and web viewer for ITMO.Widgets campus maps. Independent student project, not an official ITMO service. The source is public; no university plans, credentials or student records are distributed here.

[Product spec](https://github.com/alllexey-dev/ITMO.Widgets/issues/814) | [Architecture](docs/architecture.md) | [Import](internal/importer/README.md) | [v2 format](schema/README.md) | [Viewer and routing](ui/src/viewer/README.md)

## Local demo

Requires Go 1.26+, Node 24+, npm, Docker Compose v2+, Make and OpenSSL. Run from the repository root:

```sh
make dev
```

Open [the viewer](http://127.0.0.1:8743/) or [the editor](http://127.0.0.1:8743/editor?building=demo); the editor needs a window at least 900 px wide. The loopback-only demo grants a synthetic administrator role and creates a fictional two-floor building. Do not expose demo mode through a reverse proxy or point it at a production database. PostgreSQL listens on 127.0.0.1:55842. Keep the generated local DB configuration with its volume. Stop the app with Ctrl+C, then run make stop to stop PostgreSQL without deleting its data.

`make prefix` serves the same demo at http://127.0.0.1:8792/map/, with a loopback proxy that strips the prefix as a shared domain would. MAP_PORT changes the port; the service takes the next one.

## Walk through the first release

1. Open the editor. In room 1302 choose a desk, move it and see the attached seats follow. Place a socket from the "Добавить" tab. Try snapping, duplication (drag with Alt), undo, hiding the panel and "Глазами студента". The "..." menu lists the keys.
2. Open the "Места" tab and choose seat 7. Check the target, detach and reconfirm it. Demo category 1262 uses invented targets 1 to 14. Do not reuse these as production mappings. A decorative chair has no binding.
3. Wait for the draft to be saved; the state is under the name of the building. Reload the editor and verify the change persisted. Open the viewer in another tab: it still has the previous publication. Press "Опубликовать", check the list of changes and confirm. Refresh the viewer, search for 1302 and inspect the new placement.
4. Route from the entrance on floor 2 to seat 7 on floor 3. Compare stairs and lift. Directions end at the room entrance and highlight the seat. A test closure can be added with "Проходы". This is not a real-world accessibility assessment.
5. In "Версии плана" of the "..." menu reverse a change or roll back the building. When the Go process is stopped the generated files remain on disk. Inspect the manifest and verify the referenced hashes. The local demo never calls the real booking system.

The editor supports JSON transfer of layouts and templates. Live catalog reconciliation and bookings are native app responsibilities. An operator must verify the physical seat layout and real category/target IDs before any real seat publication. No live campus assets are downloaded on startup.

## Web UI

One Vite app in `ui/`: the viewer, the editor, the sign-in and the states around them. Components come from Astryx, the theme, the header and the account menu from `@itmo-widgets/frame`, the shared frame of the ITMO.Widgets sites. The package is not on npm: its tarball is in `ui/vendor/`. To update it, put the new tarball there, run `npm install ./vendor/<file>` in `ui/` and delete the old one.

The base of the UI is set at build time: `MAP_BASE=/map/ npm run build` makes the assets, API calls and links start with `/map/`; the default is `/`. The proxy must strip the prefix, the service itself knows nothing of it. With the default base the header links to widgets.alllexey.dev; with a prefix it takes the site to be its own origin and asks it for `/api/nav` and `/img/icon.webp`.

`npm run dev` in `ui/` serves the UI with reload and passes the API to a running `make dev` (or to MAP_SERVICE).

## Checks

```sh
make db
make build
make check
make test
```

The last command runs integration tests against an isolated schema in local PostgreSQL. CI uses MAP_TEST_DATABASE_URL for the same flow. No live sign-in or booking is needed.

## As a service of the site

With `MAP_ACCESS=site` the map is a public service of ITMO.Widgets under a path of its site: the viewer opens without a sign-in, also while the Widgets backend is down, and the editor needs the role `editor`, `moderator` or `admin`. The proxy in front names the visitor in `X-IW-User` and `X-IW-Role` and proves itself with `X-IW-Secret`, which must equal `MAP_SITE_SECRET`. It must remove these headers from the visitor's own request. Without a secret everybody is a viewer. Build the UI for the path: `docker build --build-arg MAP_BASE=/map/ .`.

## On its own, with a sign-in

Without `MAP_ACCESS` the viewer itself asks for a sign-in. Run the binary without --demo behind an HTTPS endpoint. Register a dedicated public app client (kind app, not web) in ITMO.Widgets with required identity only, no service scopes and no ITMO grants. The backend must support identity. Confirm on a phone through ITMO.Widgets. This authenticates the account, not current student status. Test with an isolated provider before enabling real users. The map does not register clients or modify the Widgets backend.

| Setting | Meaning |
| --- | --- |
| DATABASE_URL | Required PostgreSQL DSN, provided outside Git |
| MAP_OUTPUT | Dedicated output directory, default .local/mirror/app/v2 |
| MAP_UI | Built frontend, default ui/dist; its base comes from MAP_BASE at build time |
| WIDGETS_ORIGIN | HTTPS Widgets origin without trailing slash, default https://widgets.alllexey.dev |
| WIDGETS_CLIENT_ID | Registered identity-only app, default itmo-map |
| MAP_ACCESS | `site`: a service of the site, see above; WIDGETS_* and MAP_ROLES are not used |
| MAP_SITE_SECRET | The secret of the service, the same as the proxy sends |
| MAP_ROLES | Server-side JSON dictionary of ISU strings to editor, moderator or admin; absent entries are viewers |

```sh
./bin/itmo-map serve -addr 127.0.0.1:8743
```

Keep the output root outside the UI directory. Route /api and /app/v2 through the authenticated process, not a static alias. Disable credential logging, apply rate limits at the edge, and do not forward third-party credentials. A pre-existing public native mirror is a separate delivery channel. Use separate databases and output directories for environments.

## Operations

Use the [local import guide](internal/importer/README.md) for a permitted snapshot. The command imports one building and publishes safe changes. No credentials or real data belong in the repository. Use rebuild to regenerate the mirror from the current database. The withdraw operation takes a stable building ID, permanently tombstones it, removes its stored revisions and prunes unreferenced files. Only use it on an explicit takedown after operator review. It is not a routine rollback.
