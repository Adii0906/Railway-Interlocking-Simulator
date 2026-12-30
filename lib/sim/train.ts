import { sampleAt } from "./geometry"
import { exitNode } from "./layout"
import type { Destination, Direction, Layout, TrainType } from "./types"

export interface TrainConfig {
  name: string
  /** Indian Railways locomotive class hauling it. */
  loco: string
  /** Sounds its horn when starting from a platform. */
  horn: boolean
  /** km/h */
  maxSpeed: number
  /** m/s² */
  accel: number
  brake: number
  coachCount: number
  /** Seconds standing at a platform before the train is ready to go. */
  dwell: number
}

export const VEHICLE_LEN = 24
export const VEHICLE_PITCH = 26

export const TRAIN_PRESETS: Record<TrainType, TrainConfig> = {
  PASSENGER: { name: "Passenger", loco: "WAP4", horn: true, maxSpeed: 100, accel: 0.5, brake: 0.7, coachCount: 11, dwell: 60 },
  EXPRESS: { name: "Express", loco: "WAP7", horn: true, maxSpeed: 100, accel: 0.6, brake: 0.8, coachCount: 13, dwell: 60 },
  FREIGHT: { name: "Goods", loco: "WDG4", horn: false, maxSpeed: 60, accel: 0.25, brake: 0.45, coachCount: 13, dwell: 20 },
  LOCO: { name: "Light engine", loco: "WDM3D", horn: false, maxSpeed: 60, accel: 0.6, brake: 0.8, coachCount: 0, dwell: 10 },
}

export interface VehiclePose { x: number; y: number; angle: number; kind: "loco" | "coach" }

/**
 * A train is a length of track it is standing on: `trail` lists the segments under it
 * from the rear, and `head` is the distance of its front from the start of the trail.
 */
export class Train {
  readonly id: string
  readonly type: TrainType
  readonly cfg: TrainConfig
  dir: Direction
  trail: string[]
  head: number
  /** m/s */
  speed = 0
  /** Operator-set ceiling, km/h. */
  speedLimit: number
  destination: Destination | null = null
  held = false
  emergency = false
  /** Parked trains ignore signals until given a destination or a route. */
  parked = false
  /** Counts down while standing at the booked platform. */
  dwell: number | null = null

  constructor(id: string, type: TrainType, dir: Direction, trail: string[], head: number) {
    this.id = id
    this.type = type
    this.cfg = TRAIN_PRESETS[type]
    this.dir = dir
    this.trail = trail
    this.head = head
    this.speedLimit = this.cfg.maxSpeed
  }

  get length() {
    return (this.cfg.coachCount + 1) * VEHICLE_PITCH
  }

  private segLen(layout: Layout, i: number) {
    return layout.segments[this.trail[i]].poly.length
  }

  /** Segment under the front of the train, and how far the front is into it. */
  front(layout: Layout): { segment: string; offset: number } {
    let before = 0
    for (let i = 0; i < this.trail.length - 1; i++) before += this.segLen(layout, i)
    return { segment: this.trail[this.trail.length - 1], offset: this.head - before }
  }

  /** Segments with any part of the train on them. */
  occupiedSegments(layout: Layout): string[] {
    const tail = this.head - this.length
    let start = 0
    return this.trail.filter((_, i) => {
      const end = start + this.segLen(layout, i)
      const under = end > tail && start < this.head
      start = end
      return under
    })
  }

  dropCleared(layout: Layout) {
    while (this.trail.length > 1 && this.segLen(layout, 0) <= this.head - this.length) {
      this.head -= this.segLen(layout, 0)
      this.trail.shift()
    }
  }

  /** Driver changes ends: the old rear becomes the front. */
  changeEnds(layout: Layout) {
    const total = this.trail.reduce((sum, _, i) => sum + this.segLen(layout, i), 0)
    const newHead = total - (this.head - this.length)
    const newTail = total - this.head
    this.trail.reverse()
    this.dir = this.dir === "UP" ? "DOWN" : "UP"
    this.head = newHead
    let skipped = 0
    while (skipped + this.segLen(layout, 0) <= newTail) {
      skipped += this.segLen(layout, 0)
      this.trail.shift()
      this.head = newHead - skipped
    }
  }

  /** World pose at a distance behind the front. */
  poseAt(layout: Layout, behind: number): { x: number; y: number; angle: number } {
    let s = this.head - behind
    for (let i = 0; i < this.trail.length; i++) {
      const { poly } = layout.segments[this.trail[i]]
      if (s <= poly.length || i === this.trail.length - 1) {
        const pose = sampleAt(poly, this.dir === "UP" ? s : poly.length - s)
        return this.dir === "UP" ? pose : { ...pose, angle: pose.angle + Math.PI }
      }
      s -= poly.length
    }
    return { x: 0, y: 0, angle: 0 }
  }

  vehicles(layout: Layout): VehiclePose[] {
    return Array.from({ length: this.cfg.coachCount + 1 }, (_, i) => {
      const nose = this.poseAt(layout, i * VEHICLE_PITCH + 1)
      const rear = this.poseAt(layout, i * VEHICLE_PITCH + 1 + VEHICLE_LEN)
      // Each vehicle rides on its two ends, so it turns through curves like a real one.
      return {
        x: (nose.x + rear.x) / 2, y: (nose.y + rear.y) / 2,
        angle: Math.atan2(nose.y - rear.y, nose.x - rear.x),
        kind: i === 0 ? "loco" : "coach",
      }
    })
  }

  frontNode(layout: Layout) {
    return exitNode(layout, this.trail[this.trail.length - 1], this.dir)
  }
}
