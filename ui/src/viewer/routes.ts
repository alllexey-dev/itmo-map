import type { Building, Edge, MapObject, Point, RouteNode } from '../model'

export type Place = MapObject | (Point & { level: number })
export type Mode = 'recommended' | 'indoor' | 'stepFree'
export type Path = { nodes: RouteNode[]; edges: Edge[]; distance: number; modes: Mode[] }
type Precision = 'exact' | 'door' | 'nearest'
type Endpoint = { nodes: RouteNode[]; precision: Precision }
type Visit = { node: RouteNode; cost: number; distance: number; previous?: Visit; edge?: Edge }

const modes: Mode[] = ['recommended', 'indoor', 'stepFree']

export function closed(edge: Edge, now: number) {
  // A malformed closure must not make a passage walkable.
  return Boolean(edge.until && !(Date.parse(edge.until) <= now))
}

class Queue {
  private heap: Visit[] = []

  push(item: Visit) {
    const h = this.heap
    let i = h.length
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (h[parent].cost <= item.cost) break
      h[i] = h[parent]
      i = parent
    }
    h[i] = item
  }

  pop() {
    const h = this.heap
    const first = h[0]
    const last = h.pop()
    if (last && h.length) {
      let i = 0
      while (i * 2 + 1 < h.length) {
        let next = i * 2 + 1
        if (h[next + 1]?.cost < h[next].cost) next++
        if (last.cost <= h[next].cost) break
        h[i] = h[next]
        i = next
      }
      h[i] = last
    }
    return first
  }
}

function graph(building: Building, now: number) {
  const nodes = new Map((building.nodes ?? []).filter((n) => !n.private).map((n) => [n.id, n]))
  const outgoing = new Map<string, Edge[]>()
  for (const edge of building.edges ?? []) {
    const from = nodes.get(edge.from)
    const to = nodes.get(edge.to)
    if (!from || !to || closed(edge, now) || !Number.isFinite(edge.distance) || edge.distance < 0) continue
    if (edge.weight != null && (!Number.isFinite(edge.weight) || edge.weight < 0)) continue
    if (!['walk', 'lift', 'stairs', 'ramp', 'yard'].includes(edge.kind)) continue
    if (from.level !== to.level && !['lift', 'stairs', 'ramp'].includes(edge.kind)) continue
    if (!outgoing.has(edge.from)) outgoing.set(edge.from, [])
    outgoing.get(edge.from)!.push(edge)
  }

  function walk(starts: RouteNode[], mode: Mode | 'distance') {
    const visits = new Map<string, Visit>()
    const queue = new Queue()
    for (const node of starts) queue.push({ node, distance: 0, cost: 0 })
    for (let visit = queue.pop(); visit; visit = queue.pop()) {
      if (visits.has(visit.node.id)) continue
      visits.set(visit.node.id, visit)
      for (const edge of outgoing.get(visit.node.id) ?? []) {
        if (visits.has(edge.to)) continue
        if (mode === 'stepFree' && (!edge.stepFree || edge.kind === 'stairs')) continue
        if (mode === 'indoor' && edge.kind === 'yard') continue
        const weight = mode === 'distance' ? 1 : edge.weight || 1
        queue.push({
          node: nodes.get(edge.to)!,
          previous: visit,
          edge,
          distance: visit.distance + edge.distance,
          cost: visit.cost + edge.distance * weight,
        })
      }
    }
    return visits
  }

  function alternatives(starts: RouteNode[], ends: RouteNode[], recommended?: Map<string, Visit>) {
    const paths: Path[] = []
    for (const mode of modes) {
      const visits = mode === 'recommended' && recommended ? recommended : walk(starts, mode)
      const end = shortest(ends, visits)
      if (!end) continue
      const path: Path = { nodes: [], edges: [], distance: end.distance, modes: [mode] }
      for (let v: Visit | undefined = end; v; v = v.previous) {
        path.nodes.push(v.node)
        if (v.edge) path.edges.push(v.edge)
      }
      path.nodes.reverse()
      path.edges.reverse()
      const same = paths.find(
        (p) =>
          p.nodes[0] === path.nodes[0] &&
          p.edges.length === path.edges.length &&
          p.edges.every((edge, i) => edge === path.edges[i])
      )
      if (same) same.modes.push(mode)
      else paths.push(path)
    }
    return paths
  }

  return { nodes, walk, alternatives }
}

function shortest(ends: RouteNode[], visits: Map<string, Visit>) {
  let best: Visit | undefined
  for (const node of ends) {
    const v = visits.get(node.id)
    if (v && (!best || v.cost < best.cost)) best = v
  }
  return best
}

// Editor route tests use node IDs directly; no snapping or invented edges.
export function routes(building: Building, from: string, to: string, now = Date.now()): Path[] {
  const g = graph(building, now)
  const start = g.nodes.get(from)
  const end = g.nodes.get(to)
  return start && end ? g.alternatives([start], [end]) : []
}

function endpoints(building: Building) {
  const byObject = new Map<string, RouteNode[]>()
  const byRoom = new Map<string, RouteNode[]>()
  const objects = new Map(building.objects.map((o) => [o.id, o]))
  function add(index: Map<string, RouteNode[]>, id: string, node: RouteNode) {
    if (!index.has(id)) index.set(id, [])
    index.get(id)!.push(node)
  }
  for (const node of building.nodes ?? []) {
    if (!node.object) continue
    const obj = objects.get(node.object)
    if (!obj || obj.level !== node.level) continue
    add(byObject, obj.id, node)
    if (obj.kind === 'door') {
      const rooms = [obj.room, ...(obj.props?.connects ?? '').split(',')]
      for (const id of rooms) if (id?.trim()) add(byRoom, id.trim(), node)
    }
  }

  return (place: Place, candidates: Iterable<RouteNode>): Endpoint => {
    if ('id' in place) {
      const direct = byObject.get(place.id)
      // A known but restricted or disconnected endpoint is not a missing endpoint.
      if (direct) return { nodes: direct.filter((n) => !n.private), precision: 'exact' }
      const room = place.kind === 'room' ? place.id : place.room
      if (room) {
        const doors = byRoom.get(room) ?? byObject.get(room)
        if (doors)
          return { nodes: doors.filter((n) => !n.private && n.level === place.level), precision: 'door' }
      }
    }
    let distance = Infinity
    let nearest: RouteNode | undefined
    for (const node of candidates) {
      if (node.level !== place.level) continue
      const d = Math.hypot(node.x - place.x, node.y - place.y)
      if (d < distance) {
        distance = d
        nearest = node
      }
    }
    return { nodes: nearest ? [nearest] : [], precision: 'nearest' }
  }
}

export function directions(building: Building, from: Place, to: Place, now = Date.now()) {
  const g = graph(building, now)
  const endpoint = endpoints(building)
  const start = endpoint(from, g.nodes.values())
  const visited = g.walk(start.nodes, 'recommended')
  const end = endpoint(
    to,
    Array.from(visited.values(), (v) => v.node)
  )
  return {
    start: start.precision,
    end: end.precision,
    paths: g.alternatives(start.nodes, end.nodes, visited),
  }
}

// One traversal for the entire result set. Do not rank arbitrary snapped points,
// or claim an interior object is reachable just because its room door is.
export function nearby(building: Building, from: Place, places: MapObject[], now = Date.now()) {
  const g = graph(building, now)
  const endpoint = endpoints(building)
  const start = endpoint(from, g.nodes.values())
  const visited = g.walk(start.nodes, 'distance')
  return places
    .flatMap((place) => {
      if ('id' in from && place.id === from.id) return []
      const end = endpoint(place, [])
      if (end.precision === 'door' && place.kind !== 'room') return []
      const v = shortest(end.nodes, visited)
      return v ? [{ place, distance: v.distance, start: start.precision, end: end.precision }] : []
    })
    .sort((a, b) => a.distance - b.distance)
}
