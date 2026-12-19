export interface Point {
  x: number
  y: number
}
export interface Anchor extends Point {
  kind: 'parent' | 'wall' | 'corner'
  id: string
}
export interface Booking {
  category: number
  target: number
  confirmed: boolean
}
export interface MapObject extends Point {
  id: string
  kind: string
  level: number
  name: string
  source?: string
  isu?: string
  room?: string
  w?: number
  h?: number
  angle?: number
  polygon?: Point[]
  anchor?: Anchor
  booking?: Booking
  props?: Record<string, string>
}
export interface Kind {
  name: string
  color: string
  icon: string
  aliases?: string[]
  fields?: string[]
}
export interface RouteNode extends Point {
  id: string
  level: number
  object?: string
  private?: boolean
}
export interface Edge {
  from: string
  to: string
  kind: string
  distance: number
  weight?: number
  stepFree?: boolean
  until?: string
  reason?: string
}
export interface Template {
  name: string
  version: number
  objects: MapObject[]
}
export interface Building {
  id: string
  name: string
  source?: string
  lat: number
  lon: number
  bearing: number
  objects: MapObject[]
  types: Record<string, Kind>
  nodes: RouteNode[]
  edges: Edge[]
  templates?: Record<string, Template>
}
