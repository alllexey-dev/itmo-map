import type { Building, Edge, MapObject, RouteNode } from '../model'

type Items<T> = (T | [from: number, count: number])[]
/** A building written against another version of it: a pair is a run of items taken from that version. */
export type Delta = Omit<Building, 'objects' | 'nodes' | 'edges'> & {
  objects: Items<MapObject>
  nodes: Items<RouteNode>
  edges: Items<Edge>
}

/** Go writes empty lists as null. */
export const whole = (b: Building): Building => ({
  ...b,
  objects: b.objects ?? [],
  nodes: b.nodes ?? [],
  edges: b.edges ?? [],
  types: b.types ?? {},
})

const take = <T>(base: T[], items: Items<T>): T[] =>
  items.flatMap((v) => (Array.isArray(v) ? base.slice(v[0], v[0] + v[1]) : [v]))

/** The building itself. What did not change is the very same objects as in `base`. */
export const expand = (base: Building, delta: Delta): Building =>
  whole({
    ...delta,
    objects: take(base.objects, delta.objects),
    nodes: take(base.nodes, delta.nodes),
    edges: take(base.edges, delta.edges),
  })

function runs<T extends object>(base: T[], list: T[]): Items<T> {
  const at = new Map(base.map((v, i) => [v, i]))
  const out: Items<T> = []
  let run: [number, number] | undefined
  for (const v of list) {
    const i = at.get(v)
    if (i === undefined) {
      out.push(v)
      run = undefined
    } else if (run && run[0] + run[1] === i) run[1]++
    else out.push((run = [i, 1]))
  }
  return out
}

/** Edits never change an object in place, so whatever is not the same object as in `base` is sent. */
export const since = (base: Building, building: Building): Delta => ({
  ...building,
  objects: runs(base.objects, building.objects),
  nodes: runs(base.nodes, building.nodes),
  edges: runs(base.edges, building.edges),
})
