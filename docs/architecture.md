# Architecture

One Go program owns the write side. PostgreSQL holds editable documents and revision history. The delivery interface is a directory of immutable building assets and one replaceable manifest. A static host can keep serving a plan during an editing outage. The browser reads the same versioned contract intended for mobile clients, not the editor database.

## Dependency rules

- The plan module owns the portable model and geometry invariants. It knows neither SQL, source archives nor HTTP. A room, a desk and a workspace have distinct identities. Only a workspace binding names a provider target. Moving furniture cannot create a route.
- The importer translates licensed inputs to metric plans. Keep upstream observations distinct from editorial choices. A source outage is not a deletion. Content identifiers and physical identity are different.
- Editing works on a snapshot with an expected revision. A stale write must fail explicitly. A correction does not change the stored upstream input. A draft is not public.
- Publication validates a complete revision and projects only allowed public data. Write every dependency before replacing the manifest. Withdrawal takes priority over retention. No admin requests are needed to browse.
- The editor and viewer share the contract, not authorization. The server checks privileges; hiding a button does not grant or revoke access. MyITMO availability, owner names and private overlays do not belong in static files.
- Appearance comes from the shared frame package and Astryx components with theme tokens. The logic of the UI (walls, plan edits, the list of changes, search, routes) lives in files without React and is tested with plain Node. The address prefix is a build setting (`ui/src/base.ts`), not a server route.
- Keep publication and authoring independent of deployment. No credentials, real floor archives, user data or server configuration in Git. Synthetic fixtures exercise the whole flow.

## Ownership

The editor maintains placement, template instances, corrections and graph edits. The viewer resolves stable links, renders published shapes and computes routes locally. Native Android and iOS, live bookings and the deployment repository are separate deliverables. Do not mount the editor's working directory as the public root.

## Web access decision

The source repository is public. The hosted map is a public service of the ITMO.Widgets site (`MAP_ACCESS=site`): viewing needs no account and does not depend on the Widgets backend, editing needs a role that the site's proxy confirms on every request with a shared secret. The service keeps no session and no list of roles there. No change to existing native clients or their v1 mirror is implied.

A map on a domain of its own signs people in itself, which is not proof of current enrollment:

1. The browser creates a temporary X25519 public key and 16 random bytes locally, then sends their Widgets pairing commitment. The link fragment stays in the browser and the phone.
2. Go requests only the required identity grant for the configured app client. The claim secret is held in memory (one server process). A short-lived, opaque, host-only cookie binds polling to the browser. Approve on the phone; the QR is for authentication, never navigation. Restarting during pairing requires a new attempt.
3. On success the connection token is a Secure, HttpOnly, SameSite=Strict, host-only cookie with a seven-day browser lifetime. Go calls the configured Widgets /api/client/me over HTTPS, never accepts identity from request headers, and checks client ID, identity grant, absence of extra grants and revocation. No identity token is interpreted without verification: the signed token returned on claim is not used; the authoritative response comes directly from Backend. The browser never receives an ITMO token.
4. Each protected request including static files requires this check. Provider failure denies access; a mirror directory can survive an editor outage but needs a separate authenticated gateway if served independently. Sign-out clears local cookies and requests connection revocation. Expired browser cookies alone do not revoke upstream connections. No user identity is included in map bundles.

## Operational boundaries

- Single campus, low editorial concurrency. Store one JSON aggregate per building in PostgreSQL, `json` rather than `jsonb`: it is read and written whole, and parsing a plan with its history into `jsonb` took more memory than the database container has. Keep the last 12 published revisions, accepted upstream baseline, current private conflict list, quarantined source fingerprints, private drafts and submitted reviews. Use an expected base and version and serialize mutations with a transaction advisory lock. This trades write amplification for a small consistency surface; not intended for live co-editing.
- The CLI is the trusted operator interface for imports, prepared objects (`put`) and withdrawal. `put` publishes at once, with the checks of any publication; an open draft becomes stale. Automatic merges retain held values; use the editor to review differences and publish corrections. A subsequent import reconciles accepted values. Building, level and object mode rules are supplied on each run. No remote polling daemon or third-party access is required.
- The DB commit precedes the mirror refresh. Build files under a dedicated root, switch the manifest last. If a refresh fails, the DB may be ahead: repair the filesystem and run rebuild, do not replay the edit. Stop delivery during failed withdrawal. Ordinary updates leave older blobs for existing readers. Withdrawal removes unreferenced blobs; do not mix independently managed files into this root.
- A draft autosaves online. Editor and server exchange a draft as its difference from the published plan ([delta.go](../internal/plan/delta.go), [delta.ts](../ui/src/editor/delta.ts)); the published plan itself has an address with the hash of its content and stays in the browser cache. Stale writes fail; download local work before discarding a draft. Editors may submit a snapshot for publisher review. A new publication invalidates superseded submissions but not their authors' drafts. An individual reversal conflicts on overlapping objects or changed graph/catalog units. Whole-building rollback quarantines newer source revisions.
