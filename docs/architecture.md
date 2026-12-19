# Architecture

One Go program owns the write side. PostgreSQL holds editable documents and revision history. The delivery interface is a directory of immutable building assets and one replaceable manifest. A static host can keep serving a plan during an editing outage. The browser reads the same public contract as a mobile client, not the editor database.

## Dependency rules

- The plan module owns the portable model and geometry invariants. It knows neither SQL, source archives nor HTTP. A room, a desk and a workspace have distinct identities. Only a workspace binding names a provider target. Moving furniture cannot create a route.
- The importer translates licensed inputs to metric plans. Keep upstream observations distinct from editorial choices. A source outage is not a deletion. Content identifiers and physical identity are different.
- Editing works on a snapshot with an expected revision. A stale write must fail explicitly. A correction does not change the stored upstream input. A draft is not public.
- Publication validates a complete revision and projects only allowed public data. Write every dependency before replacing the manifest. Withdrawal takes priority over retention. No admin requests are needed to browse.
- The editor and viewer share the contract, not authorization. The server checks privileges; hiding a button does not grant or revoke access. MyITMO availability, owner names and private overlays do not belong in static files.
- Keep publication and authoring independent of deployment. No credentials, real floor archives, user data or server configuration in Git. Synthetic fixtures exercise the whole flow.

## Ownership

The editor maintains placement, template instances, corrections and graph edits. The viewer resolves stable links, renders published shapes and computes routes locally. Native Android and iOS, live bookings and the deployment repository are separate deliverables. Do not mount the editor's working directory as the public root.
