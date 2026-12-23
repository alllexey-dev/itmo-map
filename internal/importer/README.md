# Campus snapshots

Only use local snapshots you have permission to process and serve. Keep the originals and modes file outside the repository and public output. The importer does not fetch files, follow a schedule, access student services or import booking data. It reads a single building. No source file, missing tile, malformed graph or missing catalog entry is a request to delete a building.

## Try it without publishing

The default tests generate a synthetic XYZ tree and an equivalent zipped MBTiles database. An optional local test reads a permitted tree twice, validates geometry, checks the quarantine fingerprint and merges after a JSON round trip. It prints counts and does not touch PostgreSQL or publish files.

```sh
go test ./internal/importer
CAMPUS_IMPORT_TREE=/path/to/web/public CAMPUS_IMPORT_ID=13 go test -count=1 -v ./internal/importer -run '^TestLocalTree$'
```

## Import into an isolated local workspace

These commands write to local PostgreSQL and publish accepted changes to the local mirror. First run `make db build` from the repository root. Choose a stable internal building ID once. Keep using it even if the display name changes. Never reuse an ID for a different building.

```sh
./scripts/local import -path /path/to/web/public -source 13 -id kron
```

The tree contains `buildings.json`, `tiles/13/<zoom>/<x>/<y>.pbf` (XYZ) and `graph/13.json`. Catalog centers are latitude first. Alternatively, supply a ZIP with exactly `13.mbtiles` (TMS) and `transition.json` in its root. Set the name, center and bearing from your permitted catalog. The origin is frozen on subsequent CLI imports.

```sh
./scripts/local import -path /path/to/13.zip -source 13 -id kron \
  -name "$BUILDING_NAME" -lat "$CENTER_LAT" -lon "$CENTER_LON" -bearing "$BEARING"
```

For updates, add `-modes /path/to/modes.json`. Keys in decreasing priority are the internal object ID, its containing room ID, `level:<source level>` and `building`. Rules apply to this invocation; supply the file each time. The default is `automatic`. Start from an approved snapshot in automatic mode, then use an override to hold incoming edits for review or keep independent local values. Explicitly associated objects inherit the room mode; a wall with no room link does not.

```json
{
  "building": "automatic",
  "level:2": "reviewed",
  "replace-with-internal-room-id": "independent"
}
```

## Put prepared objects on a plan

Furniture and seats prepared outside the editor, for example from a measured sketch, go straight into the published plan. The file is a list of objects of the plan with stable IDs, so a corrected file can be put again: a known ID is replaced. Unlike the editor's JSON import it keeps the confirmed booking targets, so check them first.

```sh
./scripts/local put -id kron -path /path/to/objects.json -note "Seats of 1302"
```

## What is recovered

- Read the highest zoom only. Both plain and gzip vector tiles are supported. Limits include 12,000 tiles, 2 MiB per tile, 128 MiB of decoded tile bytes, 128 MiB for the archive and extracted database, 16 MiB for the graph and 50,000 nodes.
- Clip duplicated tile buffers at the integer grid boundary before union. Check for invalid rings and exposed tile seams over 1 cm. A true edge exactly on a tile boundary may require source inspection. Simplify within 3 mm. Emit wall footprint boundaries as editable segments, not guessed center lines, doors or shortcuts.
- Preserve room numbers, titles, references and points of interest. For holes or multipart geometry that cannot be represented by one polygon, keep only the label where available. Positions are local metres east and south of the catalog center; bearing is a camera setting. Levels are not renumbered.
- Keep directed graph distances, weights, outdoor edges and private nodes. Link only an unambiguous area reference on the same level. Prefer the node's integer level over interpolated stair heights. No edge is certified step-free by import. Unmapped areas do not gain generated entrances.

## Review semantics

`Read` creates a candidate with new object UUIDs. `Fingerprint` removes these transient values before hashing the parsed snapshot. `Merge` aligns the candidate to the prior source, not to the editor's corrected geometry. Exact unique geometry is matched first. A changed shape needs a unique match in both directions, for example overlap greater than 75% of the larger polygon. Wall endpoints must stay within one metre with nearly unchanged length. A source number alone cannot reassign an existing link.

Store the returned authored document, accepted source and private conflicts together. A local correction survives an unrelated upstream change. Equal edits converge. Contour and position are one value, properties are compared by key, and connectivity is reviewed as one graph if it conflicts with local routes. Rigid wall changes carry anchored objects. Ambiguous changes, missing supports, removals and split or merge candidates retain the prior affected objects. Review proposed successors separately before retiring originals or reconfirming bindings. No link redirects or booking transfers are inferred. Publication validation still runs on the whole result.

There is no automatic conflict timer. A retry of the same snapshot keeps conflicting fields pending. A rejected import leaves the last published plan in place. Withdrawal and quarantine are workspace decisions, not a reason to fall back to another source.
