/** The biggest buildings lead the list; a newcomer sees the first of them. */
const FIRST = ['kron', 'lomo']

/** The buildings in the order of the menu: the leading ones, then the rest by name. */
export function ordered<T extends { id: string; name: string }>(buildings: T[]): T[] {
  const rank = (b: T) => (FIRST.includes(b.id) ? FIRST.indexOf(b.id) : FIRST.length)
  return buildings.toSorted((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ru'))
}

/** The building to open: the one the address names, else the last one opened here, else the first. */
export function pickEntry<T extends { id: string }>(
  buildings: T[],
  requested: string | null,
  last: string | null
): T | undefined {
  const find = (id: string | null) => buildings.find((b) => b.id === id)
  return requested ? find(requested) : (find(last) ?? buildings[0])
}

const KEY = 'map-building'
// The storage may be closed to the page: then every visit starts with the first building.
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
