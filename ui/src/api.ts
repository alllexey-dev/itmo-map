import { at } from './base'
import type { Building, MapObject, Kind, Edge, RouteNode } from './model'
export type Actor = { role: 'viewer' | 'editor' | 'moderator' | 'admin'; demo: boolean }
export type Report = { errors: string[]; warnings: string[] }
export type Work = {
  reviews?: string[]
  /** `over` names the published plan the draft was read against. */
  draft: { version: number; base: number; over: string; plan: Building }
  current: Building
  source?: Building
  revision: number
  history: { number: number; when: string; note: string }[]
  conflicts?: { id: string; field: string; local: unknown; incoming: unknown }[]
  report: Report
}
interface FileRef {
  file: string
  bytes: number
  sha256: string
}
export type Entry = Pick<Building, 'name' | 'id' | 'lat' | 'lon' | 'bearing'> & {
  revision: number
  files: Record<string, FileRef>
}
export type Catalog = { schema: number; buildings: Entry[]; withdrawn: string[] }

export class LoginNeeded extends Error {}
async function request(path: string, body?: unknown) {
  const r = await fetch(
    at(path),
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Map-Request': '1' },
          body: JSON.stringify(body),
        }
  ).catch(() => {
    throw new Error('Нет связи с сервером. Повторите попытку.')
  })
  if (!r.ok) {
    if (r.status === 401 && path === 'api/me') throw new LoginNeeded()
    if (r.status === 401 && !path.startsWith('api/claim') && !path.startsWith('api/login')) location.reload()
    const e = await r.json().catch(() => ({}))
    throw new Error(e.error || 'Сервер недоступен. Повторите попытку.')
  }
  return r
}
export async function api<T>(path: string, body?: unknown): Promise<T> {
  return (await request(path, body)).json()
}
async function asset<T>(ref: FileRef): Promise<T> {
  if (!ref || !/^files\/[0-9a-f]{64}\.json$/.test(ref.file)) throw new Error('Неверное описание файла')
  const data = await (await request('app/v2/' + ref.file)).arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', data)
  if (data.byteLength !== ref.bytes || hex(new Uint8Array(digest)) !== ref.sha256)
    throw new Error('План повреждён. Обновите страницу.')
  return JSON.parse(new TextDecoder().decode(data))
}
const hex = (v: Uint8Array) => Array.from(v, (x) => x.toString(16).padStart(2, '0')).join('')
export async function load(entry: Entry): Promise<Building> {
  const { files, id, name, lat, lon, bearing } = entry
  const [rooms, objects, types, graph] = await Promise.all([
    asset<MapObject[]>(files.plan),
    asset<MapObject[]>(files.objects),
    asset<Record<string, Kind>>(files.types),
    asset<{ nodes: RouteNode[]; edges: Edge[] }>(files.graph),
  ])
  return {
    id,
    name,
    lat,
    lon,
    bearing,
    objects: rooms.concat(objects),
    types,
    nodes: graph.nodes,
    edges: graph.edges,
  }
}
