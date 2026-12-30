import type { Pt, Polyline } from "./geometry"

/** UP trains run left to right, DOWN trains right to left. Every segment is drawn left to right. */
export type Direction = "UP" | "DOWN"
export type PointPosition = "NORMAL" | "REVERSE"
export type SignalAspect = "RED" | "YELLOW" | "DOUBLE_YELLOW" | "GREEN"
export type TrainType = "PASSENGER" | "EXPRESS" | "FREIGHT" | "LOCO"

/** Smallest piece of track: joins two nodes, belongs to exactly one track section. */
export interface Segment {
  id: string
  section: string
  from: string
  to: string
  poly: Polyline
  speedLimit: number
}

export interface TrackNode {
  id: string
  at: Pt
  /** Segments ending here from the left / starting here to the right. */
  left: string[]
  right: string[]
}

/** One set of switch blades. A crossover is a single point with two ends that move together. */
export interface PointEnd {
  node: string
  section: string
  toe: string
  normal: string
  reverse: string
  /** Side of the node on which the two legs lie. */
  legs: "left" | "right"
}

export interface PointDef {
  id: string
  ends: PointEnd[]
  description: string
}

export interface SectionDef {
  id: string
  segments: string[]
}

export type SignalKind = "distant" | "home" | "starter" | "shunt" | "advanced"

export interface SignalDef {
  id: string
  name: string
  node: string
  at: Pt
  dir: Direction
  kind: SignalKind
  /** Sections in which a train is considered to be approaching this signal. */
  approach: string[]
}

export interface RoadDef {
  id: string
  name: string
  section: string
  kind: "main" | "loop" | "goods" | "siding"
  platform: number | null
}

export interface RouteDef {
  id: string
  entry: string
  /** Exit signal, or null when the route ends at a buffer stop. */
  exit: string | null
  /** Road the route leads to, or the line it leaves by. */
  destination: Destination
  label: string
  kind: "arrival" | "departure"
  dir: Direction
  segments: string[]
  sections: string[]
  points: RoutePoint[]
  /** Section beyond the exit signal kept free in case a train overruns. */
  overlap: { section: string; points: RoutePoint[] } | null
  /** Signals that would admit a movement into the side of this route. */
  flankSignals: string[]
  diverging: boolean
}

export interface RoutePoint {
  id: string
  position: PointPosition
  sections: string[]
}

/** A road id such as "PF1" or "LS1", or the line out of the station. */
export type Destination = string

export interface Layout {
  width: number
  height: number
  nodes: Record<string, TrackNode>
  segments: Record<string, Segment>
  sections: Record<string, SectionDef>
  points: Record<string, PointDef>
  signals: Record<string, SignalDef>
  roads: Record<string, RoadDef>
  routes: Record<string, RouteDef>
}

export type LogLevel = "info" | "ok" | "warn" | "refused"

export interface LogEntry {
  id: number
  t: string
  msg: string
  level: LogLevel
}
