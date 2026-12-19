# Public viewer and Studio preview

`Viewer` renders a single building. The shell selects it with `?building=<id>`
and passes the decoded object ID from `/p/<id>` as `initialId`. Floor point
links use `/?building=<id>&level=<level>&x=<metres>&y=<metres>`. Neither
link encodes a route, a booking target, or user information. Preview disables
link creation. A confirmed booking reference enables discovery only; this
viewer does not query availability or submit bookings.

Search covers the building, not only the current floor. Use the result list
instead of the SVG for keyboard or screen reader access. On the focused plan,
use arrows to pan, +/- to zoom, Home to refit, Enter to choose the center,
and Escape to back out. On touch screens use a drag or two-finger pinch.

## Routing

- `routes` takes node IDs for editor checks. `directions` takes objects or
  points for the viewer. Both use the same directed graph and closure clock.
- Bind a node directly to an object, or let a door serve a room via `room`
  or a comma-separated `props.connects` list of room IDs. A door route
  never implies a verified indoor leg to a workspace.
- If the target is unmapped, show the nearest reachable node on its floor.
  A disconnected or private explicit endpoint does not permit that fallback.
- Recommendations use distance times cost multiplier (default 1). Nearby
  ranking uses actual walking distance, with one traversal per start.
  It excludes unlinked objects and interior objects reached only to a door.
- A step-free path requires every edge to be explicitly verified and no
  stairs. Equivalent paths share a single option. Closures apply until
  the specified instant; the offline warning is not a live closure check.

Run `npm test` from `ui/` for the public model tests.
