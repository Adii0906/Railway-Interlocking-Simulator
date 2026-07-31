import type { Pt, Polyline } from "./geometry"

export type PointState = "NORMAL" | "REVERSE" | "MOVING"
export type SignalAspect = "RED" | "YELLOW" | "DOUBLE_YELLOW" | "GREEN"
export type TrainType = "PASSENGER" | "FREIGHT" | "EXPRESS"
export type Direction = "UP" | "DOWN" // UP = travelling right, DOWN = travelling left

export type PlatformStatus =
  | "EMPTY"
  | "ARRIVING"
  | "BOARDING"
  | "READY"
  | "DEPARTING"
  | "OCCUPIED"
  | "CLOSED"

export type TrainStatus =
  | "APPROACHING"
  | "ARRIVING"
  | "DWELLING"
  | "READY"
  | "DEPARTING"
  | "RUNNING_THROUGH"
  | "HELD"
  | "CLEARED"
  | "WAITING"

// A track block == a track circuit. It has geometry and an occupancy flag.
export interface Block {
  id: string
  poly: Polyline
  label?: boolean
  kind: "approach" | "throat" | "lead" | "platform" | "crossover"
}

export interface PointDef {
  id: string
  at: Pt // pivot location for rendering
  // geometry of the two blades for rendering
  normalTip: Pt
  reverseTip: Pt
}

export interface SignalDef {
  id: string
  at: Pt
  dir: Direction
  kind: "distant" | "home" | "starter" | "shunt"
  // the block this signal reads for its own occupancy protection
  protects?: string
  facingAngle: number // radians, direction the signal head points/reads toward
}

export interface PlatformDef {
  id: string
  index: number // 1..6
  blockId: string
  y: number
  xStart: number
  xEnd: number
  lengthM: number
  // arc-length along an arrival route where the train head should stop
  isMain: boolean
}

// A route is an ordered path (concatenated block polylines) plus interlocking data.
export interface RouteDef {
  id: string
  kind: "ARR" | "DEP"
  platform: number
  from: string // entry signal id
  to: string // exit signal id (destination reference)
  dir: Direction
  blocks: string[] // ordered block ids used by this route
  points: { id: string; state: "NORMAL" | "REVERSE" }[]
  // full centerline polyline of the route (built at layout time)
  poly: Polyline
  // arc-length ranges mapping to block ids for occupancy resolution
  ranges: { blockId: string; start: number; end: number }[]
  stopS?: number // where a train should stop (platform center) for ARR routes
}

// A through / running line that bypasses the platforms. AI trains loop on these
// continuously; they are completely independent of the platform interlocking.
export interface ThroughLine {
  id: string
  dir: Direction // UP = travelling right, DOWN = travelling left
  poly: Polyline
  y: number
  label: string
}

export interface Layout {
  worldW: number
  worldH: number
  blocks: Record<string, Block>
  points: Record<string, PointDef>
  signals: Record<string, SignalDef>
  platforms: PlatformDef[]
  routes: Record<string, RouteDef>
  throughLines: ThroughLine[]
  stationName: string
}

export interface LogEntry {
  t: string
  msg: string
  level: "info" | "warn" | "error" | "route"
}
