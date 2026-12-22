/** The building a newcomer sees. */
const HOME = 'kron'

/** The building to open: the one the address names, else the last one opened here, else the main one. */
export function pickEntry<T extends { id: string }>(
  buildings: T[],
  requested: string | null,
  last: string | null
): T | undefined {
  const find = (id: string | null) => buildings.find((b) => b.id === id)
  return requested ? find(requested) : (find(last) ?? find(HOME) ?? buildings[0])
}

const KEY = 'map-building'
// The storage may be closed to the page: then every visit starts with the main building.
export function lastBuilding() {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}
export function rememberBuilding(id: string) {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    // Nothing to do: see above.
  }
}
