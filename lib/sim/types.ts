import type { Pt, Polyline } from "./geometry"

export type PointState = "NORMAL" | "REVERSE" | "MOVING"
export type SignalAspect = "RED" | "YELLOW" | "DOUBLE_YELLOW" | "GREEN"
export type TrainType = "PASSENGER" | "FREIGHT" | "EXPRESS" | "LOCO"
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
  | "STABLED"

export interface Block {
  id: string
  poly: Polyline
  label?: boolean
  length: number
  kind: "approach" | "throat" | "lead" | "platform" | "crossover" | "mainline" | "yard" | "headshunt"
  occupied: boolean
  lockedBy: string | null
  section?: "station" | "upper_yard" | "lower_yard"
}

export interface PointDef {
  id: string
  at: Pt
  normalTip: Pt
  reverseTip: Pt
  state?: "NORMAL" | "REVERSE"
  moving?: boolean
  lockedBy?: string | null
}

export type Point = PointDef

export interface SignalDef {
  id: string
  at: Pt
  dir: Direction
  kind: "distant" | "home" | "starter" | "shunt"
  protects?: string
  facingAngle: number
}

export interface PlatformDef {
  id: string
  index: number
  blockId: string
  y: number
  xStart: number
  xEnd: number
  lengthM: number
  isMain: boolean
}

export interface YardSidingDef {
  id: string
  label: string
  blockId: string
  section: "upper_yard" | "lower_yard"
  y: number
  xStart: number
  xEnd: number
  purpose: "loco_stable" | "carriage_stable" | "goods" | "maintenance" | "holding"
}

export interface RouteDef {
  id: string
  kind: "ARR" | "DEP" | "THRU" | "YARD"
  platform: number
  from: string
  to: string
  dir: Direction
  blocks: string[]
  points: { id: string; state: "NORMAL" | "REVERSE" }[]
  poly: Polyline
  ranges: { blockId: string; start: number; end: number }[]
  stopS?: number
  through?: boolean
  yardSiding?: string
}

export interface Layout {
  width: number
  height: number
  upMainY: number
  dnMainY: number
  blocks: Record<string, Block>
  points: Record<string, PointDef>
  signals: Record<string, SignalDef>
  platforms: PlatformDef[]
  yardSidings: YardSidingDef[]
  routes: Record<string, RouteDef>
}

export interface LogEntry {
  t: string
  msg: string
  level: "info" | "warn" | "error" | "route"
}
