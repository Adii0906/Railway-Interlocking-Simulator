/**
 * Interlocking logic. Knows nothing about trains or drawing: it sees track sections
 * that are clear or occupied, and decides what may be locked, moved or cleared.
 *
 * Locks are never stored on points or sections. They are derived from the list of
 * active routes, so a point cannot stay locked by a route that no longer exists.
 */
import type { Layout, LogLevel, PointPosition, RouteDef, RoutePoint, SignalAspect } from "./types"

/** Simulated seconds. */
export const POINT_THROW_TIME = 4
export const APPROACH_LOCK_TIME = 120
export const OVERLAP_RELEASE_TIME = 60

export type RoutePhase =
  | "SETTING" // points moving
  | "LOCKED" // points detected and locked, entry signal may clear
  | "IN_USE" // train has passed the entry signal
  | "TIMED_RELEASE" // cancelled with a train approaching, waiting out the approach lock

export interface PointState {
  position: PointPosition
  target: PointPosition
  moving: boolean
  /** 0 = normal, 1 = reverse */
  travel: number
}

export interface ActiveRoute {
  id: string
  phase: RoutePhase
  entered: Set<string>
  released: Set<string>
  overlapHeld: boolean
  /** Simulation time at which the overlap or the approach lock expires. */
  overlapReleaseAt: number | null
  releaseAt: number | null
}

export interface Blocker {
  kind: "conflict" | "occupied" | "point" | "blocked-road" | "duplicate"
  message: string
  sections?: string[]
  point?: string
  route?: string
}

export interface RouteCheck {
  ok: boolean
  blockers: Blocker[]
  pointsToMove: RoutePoint[]
}

type Log = (msg: string, level?: LogLevel) => void

export class Interlocking {
  points: Record<string, PointState> = {}
  aspects: Record<string, SignalAspect> = {}
  active = new Map<string, ActiveRoute>()
  blockedRoads = new Set<string>()
  occupied = new Set<string>()
  now = 0

  constructor(private layout: Layout, private log: Log) {
    for (const id of Object.keys(layout.points)) {
      this.points[id] = { position: "NORMAL", target: "NORMAL", moving: false, travel: 0 }
    }
    this.updateSignals()
  }

  // ─── Derived locking ──────────────────────────────────────────────────────

  private *activeRoutes(): Generator<[ActiveRoute, RouteDef]> {
    for (const ar of this.active.values()) yield [ar, this.layout.routes[ar.id]]
  }

  /** Route holding this section as part of its path. */
  sectionRoute(section: string): string | null {
    for (const [ar, def] of this.activeRoutes()) {
      if (def.sections.includes(section) && !ar.released.has(section)) return ar.id
    }
    return null
  }

  sectionOverlap(section: string): string | null {
    for (const [ar, def] of this.activeRoutes()) {
      if (ar.overlapHeld && def.overlap?.section === section) return ar.id
    }
    return null
  }

  pointLock(pointId: string): { route: string; position: PointPosition } | null {
    for (const [ar, def] of this.activeRoutes()) {
      const inPath = def.points.find((p) => p.id === pointId && p.sections.some((s) => !ar.released.has(s)))
      if (inPath) return { route: ar.id, position: inPath.position }
      const inOverlap = ar.overlapHeld ? def.overlap?.points.find((p) => p.id === pointId) : undefined
      if (inOverlap) return { route: ar.id, position: inOverlap.position }
    }
    return null
  }

  private pointOccupied(pointId: string): string | null {
    return this.layout.points[pointId].ends.map((e) => e.section).find((s) => this.occupied.has(s)) ?? null
  }

  private detected(req: RoutePoint): boolean {
    const p = this.points[req.id]
    return !p.moving && p.position === req.position
  }

  private label = (routeId: string) => this.layout.routes[routeId].label

  /** Route from this signal that no train has used yet. */
  unusedRouteFrom(signal: string): ActiveRoute | null {
    for (const [ar, def] of this.activeRoutes()) if (def.entry === signal && ar.phase !== "IN_USE") return ar
    return null
  }

  // ─── Route setting ────────────────────────────────────────────────────────

  /** Everything that currently prevents a route from being set. Has no side effects. */
  check(routeId: string): RouteCheck {
    const def = this.layout.routes[routeId]
    const blockers: Blocker[] = []

    const own = this.unusedRouteFrom(def.entry)
    if (own) {
      return {
        ok: false, pointsToMove: [],
        blockers: [{
          kind: "duplicate", route: own.id,
          message: own.id === routeId
            ? `Route ${def.label} is already set.`
            : `${def.entry} already has route ${this.label(own.id)} set. Cancel it first.`,
        }],
      }
    }

    if (this.blockedRoads.has(def.destination)) {
      blockers.push({ kind: "blocked-road", message: `${def.destination} is blocked to traffic by the operator.` })
    }

    const wanted = def.overlap ? [...def.sections, def.overlap.section] : def.sections
    const conflicts = new Map<string, string[]>()
    for (const section of wanted) {
      const isOverlap = section === def.overlap?.section
      for (const [ar, other] of this.activeRoutes()) {
        const heldAsPath = other.sections.includes(section) && !ar.released.has(section)
        const heldAsOverlap = ar.overlapHeld && other.overlap?.section === section
        // The onward route from our exit signal may already hold our overlap, and vice versa.
        const clash = isOverlap
          ? heldAsPath && other.entry !== def.exit
          : heldAsPath || (heldAsOverlap && other.exit !== def.entry)
        if (clash) conflicts.set(ar.id, [...(conflicts.get(ar.id) ?? []), section])
      }
    }
    for (const [route, sections] of conflicts) {
      blockers.push({
        kind: "conflict", route, sections,
        message: `Conflicts with route ${this.label(route)}, which holds ${sections.join(", ")}.`,
      })
    }

    const occupied = wanted.filter((s) => this.occupied.has(s))
    if (occupied.length) {
      blockers.push({
        kind: "occupied", sections: occupied,
        message: `Track section ${occupied.join(", ")} occupied.${
          occupied.length === 1 && occupied[0] === def.overlap?.section ? " It is the overlap beyond the exit signal." : ""}`,
      })
    }

    const pointsToMove: RoutePoint[] = []
    for (const req of [...def.points, ...(def.overlap?.points ?? [])]) {
      const lock = this.pointLock(req.id)
      const state = this.points[req.id]
      if (lock && lock.position !== req.position) {
        blockers.push({
          kind: "point", point: req.id, route: lock.route,
          message: `Point ${req.id} is needed ${req.position} but locked ${lock.position} by ${this.label(lock.route)}.`,
        })
      } else if (state.target !== req.position) {
        const under = this.pointOccupied(req.id)
        if (under) {
          blockers.push({
            kind: "point", point: req.id, sections: [under],
            message: `Point ${req.id} cannot move: a train is standing on it (${under}).`,
          })
        } else pointsToMove.push(req)
      }
    }
    return { ok: blockers.length === 0, blockers, pointsToMove }
  }

  setRoute(routeId: string): RouteCheck {
    const def = this.layout.routes[routeId]
    this.log(`Route requested: ${def.label}.`)
    const result = this.check(routeId)
    if (!result.ok) {
      for (const b of result.blockers) this.log(`Route ${def.label} rejected: ${b.message}`, "refused")
      return result
    }
    this.log(`Track clear: ${def.sections.join(", ")}${def.overlap ? `; overlap ${def.overlap.section}` : ""}.`)
    // The previous arrival's overlap is taken over by this onward route.
    for (const [ar, other] of this.activeRoutes()) {
      if (other.exit === def.entry && ar.overlapHeld && ar.released.size === other.sections.length) ar.overlapHeld = false
    }
    this.active.set(routeId, {
      id: routeId, phase: "SETTING", entered: new Set(), released: new Set(),
      overlapHeld: def.overlap !== null, overlapReleaseAt: null, releaseAt: null,
    })
    for (const req of result.pointsToMove) {
      this.command(req.id, req.position)
      this.log(`Point ${req.id} commanded to ${req.position}.`)
    }
    return result
  }

  private command(id: string, target: PointPosition) {
    const p = this.points[id]
    p.target = target
    p.moving = true
  }

  /**
   * Cancel a route. The signal goes to danger at once. If a train was approaching a
   * cleared signal the route stays locked for APPROACH_LOCK_TIME, because the driver
   * may not be able to stop.
   */
  cancelRoute(routeId: string): { ok: boolean; message: string } {
    const ar = this.active.get(routeId)
    const def = this.layout.routes[routeId]
    if (!ar) return { ok: false, message: "That route is not set." }
    if (ar.phase === "TIMED_RELEASE") return { ok: false, message: `Route ${def.label} is already being released.` }
    if (ar.phase === "IN_USE") {
      const message = `Route ${def.label} cannot be cancelled: a train is using it. It releases section by section behind the train.`
      this.log(message, "refused")
      return { ok: false, message }
    }
    const approaching = this.layout.signals[def.entry].approach.filter((s) => this.occupied.has(s))
    if (ar.phase === "LOCKED" && approaching.length) {
      ar.phase = "TIMED_RELEASE"
      ar.releaseAt = this.now + APPROACH_LOCK_TIME
      const message = `${def.entry} returned to danger. A train is approaching in ${approaching.join(", ")}, so the route stays locked for ${APPROACH_LOCK_TIME} s.`
      this.log(message, "warn")
      this.updateSignals()
      return { ok: true, message }
    }
    this.active.delete(routeId)
    this.updateSignals()
    const message = `Route ${def.label} cancelled. Points and track released.`
    this.log(message)
    return { ok: true, message }
  }

  operatePoint(id: string): { ok: boolean; message: string } {
    const p = this.points[id]
    const refuse = (why: string) => {
      const message = `Point ${id} not moved: ${why}`
      this.log(message, "refused")
      return { ok: false, message }
    }
    const lock = this.pointLock(id)
    if (lock) return refuse(`locked ${lock.position} by route ${this.label(lock.route)}.`)
    const under = this.pointOccupied(id)
    if (under) return refuse(`track section ${under} is occupied.`)
    if (p.moving) return refuse("it is already moving.")
    this.command(id, p.position === "NORMAL" ? "REVERSE" : "NORMAL")
    const message = `Point ${id} commanded to ${p.target} by operator.`
    this.log(message)
    return { ok: true, message }
  }

  // ─── Time step ────────────────────────────────────────────────────────────

  step(dt: number, now: number, occupied: Set<string>) {
    this.now = now
    this.occupied = occupied
    this.movePoints(dt)
    for (const [ar, def] of [...this.activeRoutes()]) this.stepRoute(ar, def)
    this.updateSignals()
  }

  private movePoints(dt: number) {
    for (const [id, p] of Object.entries(this.points)) {
      if (!p.moving) continue
      const goal = p.target === "REVERSE" ? 1 : 0
      const move = dt / POINT_THROW_TIME
      p.travel = goal > p.travel ? Math.min(goal, p.travel + move) : Math.max(goal, p.travel - move)
      if (p.travel !== goal) continue
      p.position = p.target
      p.moving = false
      const lock = this.pointLock(id)
      this.log(`Point ${id} detected ${p.position}${lock ? " and locked" : ""}.`)
    }
  }

  private stepRoute(ar: ActiveRoute, def: RouteDef) {
    if (ar.phase === "SETTING" && this.allDetected(ar, def)) {
      ar.phase = "LOCKED"
      this.log(`Route ${def.label} established and locked.`, "ok")
    }
    if ((ar.phase === "LOCKED" || ar.phase === "TIMED_RELEASE") && this.occupied.has(def.sections[0])) {
      if (ar.phase === "TIMED_RELEASE") {
        this.log(`Train passed ${def.entry} during the timed release. Approach locking kept the route safe.`, "warn")
      }
      ar.phase = "IN_USE"
      ar.releaseAt = null
    }
    if (ar.phase === "TIMED_RELEASE" && this.now >= ar.releaseAt!) {
      this.active.delete(ar.id)
      this.log(`Route ${def.label} released after the approach locking time.`)
      return
    }
    if (ar.phase === "IN_USE") this.releaseBehindTrain(ar, def)
  }

  /** Sectional release: each section frees only after the train was seen in it, then in the next, and has left it. */
  private releaseBehindTrain(ar: ActiveRoute, def: RouteDef) {
    const last = def.sections.length - 1
    for (const s of def.sections) if (this.occupied.has(s)) ar.entered.add(s)

    def.sections.forEach((s, i) => {
      if (ar.released.has(s) || !ar.entered.has(s)) return
      if (i > 0 && !ar.released.has(def.sections[i - 1])) return
      const clearBehind = !this.occupied.has(s) && (i === last || ar.entered.has(def.sections[i + 1]))
      // The arrival road stays protected by the train standing in it.
      const berthed = i === last && def.kind === "arrival"
      if (!clearBehind && !berthed) return
      ar.released.add(s)
      if (!berthed) {
        const freed = def.points.filter((p) => p.sections.includes(s) && p.sections.every((x) => ar.released.has(x)))
        this.log(`${s} cleared and released${freed.length ? `; ${freed.map((p) => p.id).join(", ")} unlocked` : ""}.`)
      }
    })

    if (ar.released.size !== def.sections.length) return
    if (ar.overlapHeld) {
      ar.overlapReleaseAt ??= this.now + OVERLAP_RELEASE_TIME
      const ranThrough = !this.occupied.has(def.sections[last])
      if (this.now < ar.overlapReleaseAt && !ranThrough) return
      ar.overlapHeld = false
      this.log(`Overlap ${def.overlap!.section} released: train berthed in ${def.destination}.`)
    }
    this.active.delete(ar.id)
    this.log(`Route ${def.label} completed and fully released.`, "ok")
  }

  private allDetected(ar: ActiveRoute, def: RouteDef): boolean {
    return def.points.every((p) => this.detected(p)) &&
      (!ar.overlapHeld || def.overlap!.points.every((p) => this.detected(p)))
  }

  // ─── Signals ──────────────────────────────────────────────────────────────

  /** The set route an entry signal may clear for, if every condition holds this instant. */
  private clearedRoute(signal: string): RouteDef | null {
    for (const [ar, def] of this.activeRoutes()) {
      if (def.entry !== signal || ar.phase !== "LOCKED") continue
      const trackClear = def.sections.every((s) => !this.occupied.has(s)) &&
        (!ar.overlapHeld || !this.occupied.has(def.overlap!.section))
      if (trackClear && this.allDetected(ar, def)) return def
    }
    return null
  }

  private aspectOf(id: string): SignalAspect {
    const sig = this.layout.signals[id]
    if (sig.kind === "advanced") {
      const ahead = sig.dir === "UP" ? ["TC10", "TC11"] : ["TC13", "TC12"]
      return ahead.some((s) => this.occupied.has(s)) ? "RED" : "GREEN"
    }
    if (sig.kind === "distant") {
      const home = this.aspects[sig.dir === "UP" ? "S1" : "S2"]
      return home === "GREEN" ? "GREEN" : home === "YELLOW" ? "DOUBLE_YELLOW" : "YELLOW"
    }
    const route = this.clearedRoute(id)
    if (!route) return "RED"
    if (route.diverging || !route.exit || this.aspects[route.exit] === "RED") return "YELLOW"
    return "GREEN"
  }

  /** Worked out from the far end back, because each aspect depends on the signal ahead. */
  private updateSignals() {
    const order = ["advanced", "starter", "shunt", "home", "distant"]
    for (const kind of order) {
      for (const sig of Object.values(this.layout.signals)) {
        if (sig.kind !== kind) continue
        const before = this.aspects[sig.id]
        const after = this.aspectOf(sig.id)
        this.aspects[sig.id] = after
        if (before === undefined || before === after || kind === "distant" || kind === "advanced") continue
        if (after === "RED") this.log(`Signal ${sig.id} returned to danger.`)
        else this.log(`Signal ${sig.id} ${before === "RED" ? "cleared to" : "changed to"} ${after}: ${this.explainAspect(sig.id)}`, "ok")
      }
    }
  }

  /** Plain-language reason for the current aspect. */
  explainAspect(id: string): string {
    const sig = this.layout.signals[id]
    const aspect = this.aspects[id]
    if (sig.kind === "advanced") {
      return aspect === "RED" ? "the line ahead is occupied." : "the line ahead is clear. This signal works automatically."
    }
    if (sig.kind === "distant") {
      const home = sig.dir === "UP" ? "S1" : "S2"
      return `it repeats ${home}, which is at ${this.aspects[home]}.`
    }
    const route = this.clearedRoute(id)
    if (route) {
      if (!route.exit) return `${route.destination} ends at a buffer stop.`
      if (route.diverging) return `the route to ${route.destination} takes a turnout, 30 km/h.`
      return aspect === "GREEN" ? `straight route, and ${route.exit} ahead is also off.` : `${route.exit} ahead is at danger.`
    }
    const ar = [...this.active.values()].find((r) => this.layout.routes[r.id].entry === id)
    if (!ar) return "no route is set from this signal."
    if (ar.phase === "SETTING") return "points are still moving."
    if (ar.phase === "IN_USE") return "a train has passed it into the route."
    if (ar.phase === "TIMED_RELEASE") return "the route is being cancelled."
    return "a track section in the route is occupied."
  }

  /** Simulation housekeeping when a train is lifted off the diagram. Not a signalling function. */
  discardRoutesUsing(sections: Set<string>) {
    for (const [ar, def] of [...this.activeRoutes()]) {
      const inUse = ar.phase === "IN_USE" && [...def.sections].some((s) => sections.has(s))
      if (inUse) this.active.delete(ar.id)
    }
  }
}
