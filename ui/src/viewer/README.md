# Public viewer and the editor's preview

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

On a phone (up to 760 px) the plan fills the screen: the shell passes the account
menu into the search bar instead of drawing the header.

- `catalog.ts`: names, categories, search and links. `trip.ts`: the text of a
  route, nearby places and closures. `layout.ts`: what fits on the screen.
- `walls.ts` turns walls into solid outlines, for the editor too. It joins the
  sides of one outline, takes a wall with `h` as a centre line, cuts openings at
  doors, and leaves a side that closes nothing as a line. Close up, walls get
  height (1.2 m) with a fixed viewpoint.
- `MapView.tsx` draws the plan; the editor has a canvas of its own
  (`../editor/Canvas.tsx`) with the same `symbols.tsx` and `plan.css`.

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
