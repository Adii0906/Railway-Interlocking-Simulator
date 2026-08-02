import { sampleAt, type Polyline } from "./geometry"
import type { RouteDef, TrainStatus, TrainType } from "./types"

export interface TrainConfig {
  maxSpeed: number
  accel: number
  brake: number
  coachCount: number
  vehicleLen: number
  coachColor: string
  locoColor: string
}

export const TRAIN_PRESETS: Record<TrainType, TrainConfig> = {
  PASSENGER: {
    maxSpeed: 150,
    accel: 42,
    brake: 80,
    coachCount: 7,
    vehicleLen: 26,
    coachColor: "#2f6fd4",
    locoColor: "#c8402e",
  },
  EXPRESS: {
    maxSpeed: 205,
    accel: 55,
    brake: 95,
    coachCount: 9,
    vehicleLen: 26,
    coachColor: "#b23b3b",
    locoColor: "#e8e2d0",
  },
  FREIGHT: {
    maxSpeed: 95,
    accel: 20,
    brake: 45,
    coachCount: 12,
    vehicleLen: 24,
    coachColor: "#6b4a2b",
    locoColor: "#2b2b2b",
  },
  LOCO: {
    maxSpeed: 80,
    accel: 30,
    brake: 60,
    coachCount: 0,
    vehicleLen: 26,
    coachColor: "#c8402e",
    locoColor: "#c8402e",
  },
}

export interface VehicleRender {
  x: number
  y: number
  angle: number
  kind: "loco" | "coach"
  index: number
}

let uid = 0

export class Train {
  id: string
  number: string
  type: TrainType
  cfg: TrainConfig
  routeId: string | null = null
  poly: Polyline | null = null
  s = 0
  speed = 0
  status: TrainStatus = "WAITING"
  targetPlatform: number
  dwellRemaining = 0
  totalDwell = 22
  held = false
  emergency = false
  stopS: number | null = null
  finished = false
  spawnDir: "LEFT" | "RIGHT"
  destinationChanged = false
  color: string
  ai = false
  line: string | null = null
  cruise = 0
  // yard trains start stabled in a siding
  yardSiding: string | null = null

  constructor(number: string, type: TrainType, targetPlatform: number, spawnDir: "LEFT" | "RIGHT" = "LEFT") {
    this.id = `T${++uid}`
    this.number = number
    this.type = type
    this.cfg = TRAIN_PRESETS[type]
    this.targetPlatform = targetPlatform
    this.spawnDir = spawnDir
    this.color = this.cfg.coachColor
  }

  get length(): number {
    return (this.cfg.coachCount + 1) * (this.cfg.vehicleLen + 4)
  }

  assignRoute(route: RouteDef, atStart: number) {
    this.routeId = route.id
    this.poly = route.poly
    this.s = atStart
    this.stopS = route.stopS ?? null
  }

  assignPoly(poly: Polyline, lineId: string, atStart: number) {
    this.ai = true
    this.line = lineId
    this.poly = poly
    this.routeId = null
    this.s = atStart
    this.stopS = null
  }

  // Place train stationary at given position on a polyline (for yard/stabled trains)
  placeOnPoly(poly: Polyline, atS: number) {
    this.poly = poly
    this.s = atS
    this.routeId = null
    this.stopS = null
    this.speed = 0
    this.status = "STABLED"
  }

  occupancy(): [number, number] {
    return [this.s - this.length, this.s]
  }

  vehicles(): VehicleRender[] {
    if (!this.poly) return []
    const out: VehicleRender[] = []
    const gap = this.cfg.vehicleLen + 4
    for (let i = 0; i <= this.cfg.coachCount; i++) {
      const center = this.s - gap * i - this.cfg.vehicleLen / 2
      const sp = sampleAt(this.poly, Math.max(0, center))
      out.push({
        x: sp.x,
        y: sp.y,
        angle: sp.angle,
        kind: i === 0 ? "loco" : "coach",
        index: i,
      })
    }
    return out
  }

  head() {
    if (!this.poly) return { x: 0, y: 0, angle: 0 }
    return sampleAt(this.poly, this.s)
  }
}
