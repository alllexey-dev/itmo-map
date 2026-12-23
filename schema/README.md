# Building bundle v2

The publishing unit is a building. The API root is /app/v2/. A browser fetches manifest.json (after a sign-in when the map runs on its own domain) and resolves file paths relative to that root, not relative to the current page. This is a new interchange format, not a drop-in v1 MBTiles archive. The apps of ITMO.Widgets read it natively (ITMO.Widgets ADR 0053).

## Manifest

- schema: integer 2. Clients reject an unsupported required schema. Check the withdrawal list even when the data schema cannot be read.
- withdrawn: list of stable building IDs to purge. An empty upstream catalog is never a withdrawal.
- buildings: entries with id, name, revision, lat, lon, bearing and files. Revision increases even for a rollback. A local demo has origin 0,0 and is not georeferenced.
- Each file reference contains file (files/ followed by 64 lower-case hex characters and .json), bytes (uncompressed length) and sha256 (hex digest of the uncompressed bytes).
- Fetch and verify all required dependencies of the chosen revision before swapping it in. On an interrupted update keep the last permitted coherent copy. Unknown optional additions may be ignored. Do not mix revisions.

## Assets

All JSON is UTF-8. [Go model](../internal/plan/model.go) and [TypeScript model](../ui/src/model.ts) define the field names. The viewer assembly is in [the client adapter](../ui/src/api.ts).

| Asset | Contents |
| --- | --- |
| plan | Array of room, corridor, wall and door objects |
| objects | Array of furniture, workspaces, utilities and other objects |
| types | Dictionary of object kind to display name, color, icon, aliases and optional field definitions |
| graph | Directed nodes and edges. Node IDs are numbers local to the file and change between revisions; node object IDs join the combined object arrays |
| search | Optional object ID to search terms index. The web viewer can derive search from the arrays |

Geometry is already resolved for display. Each x,y is in metres east and south of the catalog origin. For a small campus use longitude = lon + x / (R * cos(lat)) and latitude = lat - y / R with angles in radians and R = 6378137 m. Convert degrees on input and output. A polygon uses absolute positions, a wall uses a line of two or more points, other objects use a center and dimensions. Angles are clockwise degrees. Levels retain source IDs (0 denotes the first floor); do not infer identity from numbering.

A wall with a thickness h is a centre line. A wall without h is one side of a wall: sides that follow each other, the end of one being the start of the next, are its closed outline. The importer writes them this way, one segment each; the publisher joins the segments of an outline into one wall with many points, rounded to a millimetre, so a published wall ID is not the ID of every editor segment. The web viewer joins them and fills the wall; a client that draws each wall as a polyline stays correct, and so does a plan whose sides do not close.

Booking references contain numeric category and target and a confirmation flag. They are editorial links, not a promise of availability or authorization to book. Demo targets are fictional. No live occupancy, names of bookers, accounts, drafts, anchor metadata or template definitions belong in these files. Only publish approved, non-sensitive descriptions. Visibility windows affect presentation, not confidentiality.

## Browser routes

Relative to the base the UI was built for (MAP_BASE, / by default).

- /?building=demo opens the viewer.
- /p/1302?building=demo opens a stable object ID, not a search by room number.
- /?building=demo&level=2&x=3&y=4 links a floor point.
- /?building=demo&focus=1302 opens the same object as the /p/ link.
- /editor?building=demo&focus=1302 opens a private draft. Access depends on the authenticated role.

As a service of the site (MAP_ACCESS=site) the viewer, the manifest and the files are public; only /editor needs a role. On its own domain the page shell loads without a session, but no plan, deep link or asset bypasses the sign-in; a separate public mirror of the same files would NOT protect their contents.
