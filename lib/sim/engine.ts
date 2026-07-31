import { buildLayout } from "./layout"
import { sampleAt, type Polyline } from "./geometry"
import { Train, TRAIN_PRESETS } from "./train"
import type {
  Layout,
  LogEntry,
  PlatformStatus,
  PointState,
  RouteDef,
  SignalAspect,
  ThroughLine,
  TrainType,
} from "./types"

interface PointRuntime {
  state: "NORMAL" | "REVERSE"
  target: "NORMAL" | "REVERSE"
  anim: number // 0 = NORMAL, 1 = REVERSE
  moving: boolean
  lockedBy: string | null
}

interface ActiveRoute {
  routeId: string
  trainId: string | null
  entered: boolean // has the assigned train entered the route
  setAt: number // sim-time the route was commanded (drives the locking sweep)
  locked: boolean // true once every point is confirmed in place
}

// A short-lived animation record so the renderer can play a release sweep once
// a route has been dropped.
export interface ReleaseAnim {
  poly: Polyline
  at: number
  until: number
}

export interface Refusal {
  reason: string
  routeId: string
  at: number
  flashUntil: number
  blockId?: string | null
  pointId?: string | null
}

const SAFETY = 14 // world-units gap kept behind an occupied block / obstacle
const POINT_SPEED = 2.6 // anim units per second

export class Engine {
  layout: Layout
  trains: Train[] = []
  points: Record<string, PointRuntime> = {}
  signalAspect: Record<string, SignalAspect> = {}
  activeRoutes: Map<string, ActiveRoute> = new Map()
  occupancy: Record<string, string[]> = {} // blockId -> trainIds

  time = 10 * 3600 + 20 * 60 // sim seconds since midnight
  paused = false
  speedMul = 1
  night = false
  overrideMode = false
  autoMode = true

  log: LogEntry[] = []
  refusal: Refusal | null = null
  releasing: ReleaseAnim[] = []
  private trainCounter = 12900
  private aiCounter = 20500
  private spawnQueue: { type: TrainType; platform: number; dir: "LEFT" | "RIGHT" }[] = []
  closedPlatforms: Set<number> = new Set()
  private autoSpawnTimer = 6
  // per-through-line countdown timers to the next AI service
  private aiTimers: Record<string, number> = {}
  aiEnabled = true

  constructor() {
    this.layout = buildLayout()
    for (const id of Object.keys(this.layout.points)) {
      this.points[id] = { state: "NORMAL", target: "NORMAL", anim: 0, moving: false, lockedBy: null }
    }
    for (const id of Object.keys(this.layout.signals)) this.signalAspect[id] = "RED"
    for (const tl of this.layout.throughLines) this.aiTimers[tl.id] = 1 + Math.random() * 2
    this.addLog("System initialised — Railway Interlocking Simulation Jn", "info")
    this.addLog("Interlocking online. Awaiting dispatcher input.", "info")
    this.addLog("Through lines live — AI services running.", "info")
  }

  // ------------------------------------------------------------------ logging
  addLog(msg: string, level: LogEntry["level"] = "info") {
    this.log.push({ t: this.clockString(), msg, level })
    if (this.log.length > 220) this.log.shift()
  }

  clockString(): string {
    const s = Math.floor(this.time) % 86400
    const hh = String(Math.floor(s / 3600)).padStart(2, "0")
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0")
    const ss = String(s % 60).padStart(2, "0")
    return `${hh}:${mm}:${ss}`
  }

  // --------------------------------------------------------------- occupancy
  private recomputeOccupancy() {
    const occ: Record<string, string[]> = {}
    for (const id of Object.keys(this.layout.blocks)) occ[id] = []
    for (const tr of this.trains) {
      if (tr.ai) continue // AI through services never touch interlocked blocks
      if (!tr.routeId || !tr.poly) continue
      const route = this.layout.routes[tr.routeId]
      if (!route) continue
      const [tail, head] = tr.occupancy()
      for (const r of route.ranges) {
        if (head >= r.start - 1 && tail <= r.end + 1) {
          if (!occ[r.blockId].includes(tr.id)) occ[r.blockId].push(tr.id)
        }
      }
    }
    this.occupancy = occ
  }

  blockOccupiedBy(blockId: string, exceptTrain?: string): string | null {
    const list = this.occupancy[blockId] || []
    for (const id of list) if (id !== exceptTrain) return id
    return null
  }

  // ------------------------------------------------------------ interlocking
  private lockedBlocks(exceptRoute?: string): Map<string, string> {
    const map = new Map<string, string>()
    for (const [rid, ar] of this.activeRoutes) {
      if (rid === exceptRoute) continue
      const route = this.layout.routes[rid]
      for (const b of route.blocks) map.set(b, rid)
    }
    return map
  }

  setRoute(routeId: string, trainId?: string, force = false): { ok: boolean; reason?: string } {
    const route = this.layout.routes[routeId]
    if (!route) return { ok: false, reason: "Unknown route" }
    if (this.activeRoutes.has(routeId)) return { ok: true }

    if (route.kind === "ARR" && this.closedPlatforms.has(route.platform) && !force) {
      return this.refuse(routeId, `Platform ${route.platform} is CLOSED`)
    }

    const locked = this.lockedBlocks()
    // block conflict / occupancy
    for (const b of route.blocks) {
      const owner = locked.get(b)
      if (owner && !force) {
        return this.refuse(routeId, `Block ${b} locked by ${owner}`, { blockId: b })
      }
      const occBy = this.blockOccupiedBy(b, trainId)
      if (occBy && !force) {
        const t = this.trains.find((x) => x.id === occBy)
        return this.refuse(routeId, `Track ${b} occupied by ${t?.number ?? occBy}`, { blockId: b })
      }
    }
    // point conflict
    for (const pr of route.points) {
      const pt = this.points[pr.id]
      if (pt.lockedBy && pt.lockedBy !== routeId && !force) {
        return this.refuse(routeId, `Point ${pr.id} locked by ${pt.lockedBy}`, { pointId: pr.id })
      }
    }

    // commit
    for (const pr of route.points) {
      const pt = this.points[pr.id]
      pt.target = pr.state
      pt.lockedBy = routeId
      if (pt.state !== pr.state) pt.moving = true
    }
    this.activeRoutes.set(routeId, {
      routeId,
      trainId: trainId ?? null,
      entered: false,
      setAt: this.time,
      locked: false,
    })
    this.addLog(`Route ${routeId} SET${force ? " (OVERRIDE)" : ""} — points locking`, "route")
    return { ok: true }
  }

  private refuse(
    routeId: string,
    reason: string,
    target?: { blockId?: string; pointId?: string },
  ): { ok: false; reason: string } {
    this.refusal = {
      reason,
      routeId,
      at: this.time,
      flashUntil: this.time + 3,
      blockId: target?.blockId ?? null,
      pointId: target?.pointId ?? null,
    }
    this.addLog(`INTERLOCKING REFUSAL — ${reason}`, "error")
    return { ok: false, reason }
  }

  cancelRoute(routeId: string): { ok: boolean; reason?: string } {
    const ar = this.activeRoutes.get(routeId)
    if (!ar) return { ok: false, reason: "Route not set" }
    const route = this.layout.routes[routeId]
    // cannot cancel if a train is occupying the route
    for (const b of route.blocks) {
      if (this.blockOccupiedBy(b)) {
        return this.refuse(routeId, `Cannot release ${routeId} — train on route`)
      }
    }
    this.releaseRoute(routeId)
    this.addLog(`Route ${routeId} cancelled by dispatcher`, "route")
    return { ok: true }
  }

  private releaseRoute(routeId: string) {
    const route = this.layout.routes[routeId]
    if (!route) return
    for (const pr of route.points) {
      const pt = this.points[pr.id]
      if (pt.lockedBy === routeId) pt.lockedBy = null
    }
    this.activeRoutes.delete(routeId)
    // queue a release sweep animation for the renderer
    this.releasing.push({ poly: route.poly, at: this.time, until: this.time + 0.9 })
    if (this.releasing.length > 8) this.releasing.shift()
  }

  pointsInPlace(route: RouteDef): boolean {
    return route.points.every((pr) => {
      const pt = this.points[pr.id]
      return pt.state === pr.state && !pt.moving
    })
  }

  throwPoint(pointId: string): { ok: boolean; reason?: string } {
    const pt = this.points[pointId]
    if (!pt) return { ok: false, reason: "Unknown point" }
    if (pt.lockedBy && !this.overrideMode) {
      this.addLog(`Point ${pointId} refused — locked by ${pt.lockedBy}`, "error")
      return { ok: false, reason: `Locked by ${pt.lockedBy}` }
    }
    pt.target = pt.target === "NORMAL" ? "REVERSE" : "NORMAL"
    pt.moving = true
    this.addLog(`Point ${pointId} → ${pt.target}${pt.lockedBy ? " (OVERRIDE)" : ""}`, "warn")
    return { ok: true }
  }

  // --------------------------------------------------------------- signalling
  private aspectFor(signalId: string): SignalAspect {
    const sig = this.layout.signals[signalId]
    if (!sig) return "RED"

    // Home starter for arrivals
    if (signalId === "HL") return this.homeAspect()
    if (signalId === "DL") return this.distantFrom(this.homeAspect())

    // platform starters
    const m = signalId.match(/^SP(\d)$/)
    if (m) return this.starterAspect(Number(m[1]))

    if (signalId === "HR") return "RED"
    if (signalId === "DR") return "YELLOW"
    return "RED"
  }

  private homeAspect(): SignalAspect {
    // find an active ARR route
    for (const [rid] of this.activeRoutes) {
      const route = this.layout.routes[rid]
      if (route.kind !== "ARR") continue
      if (!this.pointsInPlace(route)) return "RED"
      // any block ahead occupied by a foreign train?
      for (const b of route.blocks) {
        const occ = this.blockOccupiedBy(b, this.activeRoutes.get(rid)?.trainId ?? undefined)
        if (occ) return "RED"
      }
      // route into an occupied-ahead platform => still yellow (must stop) — caution
      return "YELLOW"
    }
    return "RED"
  }

  private starterAspect(k: number): SignalAspect {
    const rid = `DEP_P${k}`
    if (!this.activeRoutes.has(rid)) return "RED"
    const route = this.layout.routes[rid]
    if (!this.pointsInPlace(route)) return "RED"
    for (const b of route.blocks) {
      if (b === `PLAT_${k}`) continue // the train itself sits here
      const occ = this.blockOccupiedBy(b, this.activeRoutes.get(rid)?.trainId ?? undefined)
      if (occ) return "YELLOW"
    }
    return "GREEN"
  }

  private distantFrom(home: SignalAspect): SignalAspect {
    switch (home) {
      case "RED":
        return "YELLOW"
      case "YELLOW":
        return "DOUBLE_YELLOW"
      case "DOUBLE_YELLOW":
        return "GREEN"
      default:
        return "GREEN"
    }
  }

  private recomputeSignals() {
    for (const id of Object.keys(this.layout.signals)) {
      this.signalAspect[id] = this.aspectFor(id)
    }
  }

  // ------------------------------------------------------------------ trains
  private nextTrainNumber(type: TrainType): string {
    this.trainCounter += type === "FREIGHT" ? 41 : 2
    return String(this.trainCounter)
  }

  spawnTrain(type: TrainType, platform: number, dir: "LEFT" | "RIGHT" = "LEFT") {
    this.spawnQueue.push({ type, platform, dir })
    this.addLog(`Spawn requested — ${type} → Platform ${platform}`, "info")
  }

  private tryProcessSpawnQueue() {
    if (this.spawnQueue.length === 0) return
    // only spawn if the left approach is clear
    if (this.blockOccupiedBy("AL1") || this.blockOccupiedBy("AL2")) return
    const job = this.spawnQueue.shift()!
    const num = this.nextTrainNumber(job.type)
    const tr = new Train(num, job.type, job.platform, "LEFT")
    const route = this.layout.routes[`ARR_P${job.platform}`]
    tr.assignRoute(route, 6)
    tr.status = "APPROACHING"
    tr.totalDwell = job.type === "FREIGHT" ? 16 : 22
    this.trains.push(tr)
    this.addLog(`Train ${num} (${job.type}) entered section — approaching Home HL`, "info")
  }

  private scanSForX(route: RouteDef, targetX: number): number {
    const { pts, cum } = route.poly
    for (let i = 1; i < pts.length; i++) {
      if ((pts[i - 1].x - targetX) * (pts[i].x - targetX) <= 0 && Math.abs(pts[i].x - pts[i - 1].x) > 0.01) {
        const t = (targetX - pts[i - 1].x) / (pts[i].x - pts[i - 1].x)
        return cum[i - 1] + t * (cum[i] - cum[i - 1])
      }
    }
    return route.poly.length
  }

  // Movement authority: furthest arc-length the train may advance to.
  private authorityFor(tr: Train): { authority: number; governing: SignalAspect } {
    const route = this.layout.routes[tr.routeId!]
    if (!route) return { authority: tr.s, governing: "RED" }

    let governing: SignalAspect = "GREEN"
    let authority = route.poly.length + 40

    if (route.kind === "ARR") {
      const homeS = this.scanSForX(route, this.layout.signals.HL.at.x) - SAFETY
      const arrActive = this.activeRoutes.has(route.id) && this.pointsInPlace(route)
      if (!arrActive || this.signalAspect.HL === "RED") {
        governing = "RED"
        if (tr.s < homeS) authority = homeS
        else authority = tr.stopS ?? route.poly.length
      } else {
        governing = this.signalAspect.HL // YELLOW when set (caution into platform)
        authority = tr.stopS ?? route.poly.length
      }
    } else {
      // departure
      const starterS = this.scanSForX(route, this.layout.signals[`SP${route.platform}`].at.x)
      const depActive = this.activeRoutes.has(route.id) && this.pointsInPlace(route)
      const asp = this.signalAspect[`SP${route.platform}`]
      if (!depActive || asp === "RED") {
        governing = "RED"
        authority = Math.max(tr.s, starterS - SAFETY)
      } else {
        governing = asp
        authority = route.poly.length + 40
      }
    }

    // clamp for foreign trains occupying blocks ahead
    for (const r of route.ranges) {
      if (r.start <= tr.s) continue
      const occ = this.blockOccupiedBy(r.blockId, tr.id)
      if (occ) {
        authority = Math.min(authority, r.start - SAFETY)
        governing = "RED"
      }
    }
    return { authority, governing }
  }

  private speedCap(aspect: SignalAspect, maxSpeed: number): number {
    switch (aspect) {
      case "GREEN":
        return maxSpeed
      case "DOUBLE_YELLOW":
        return maxSpeed * 0.62
      case "YELLOW":
        return maxSpeed * 0.42
      case "RED":
        return maxSpeed * 0.42
    }
  }

  private updateTrain(tr: Train, dt: number) {
    if (!tr.poly || !tr.routeId) return
    const route = this.layout.routes[tr.routeId]

    // Lifecycle transitions -------------------------------------------------
    if ((tr.status === "APPROACHING" || tr.status === "ARRIVING") && route.kind === "ARR") {
      if (tr.stopS != null && tr.s >= tr.stopS - 2 && tr.speed < 3) {
        tr.status = "DWELLING"
        tr.dwellRemaining = tr.totalDwell
        tr.speed = 0
        this.addLog(`Train ${tr.number} arrived & stopped at Platform ${tr.targetPlatform}`, "info")
        // release the arrival route once berthed (approach behind is now free)
        this.releaseRoute(route.id)
      }
    }

    if (tr.status === "DWELLING") {
      tr.speed = 0
      if (!tr.held) tr.dwellRemaining -= dt
      if (tr.dwellRemaining <= 0) {
        tr.status = "READY"
        this.addLog(`Train ${tr.number} ready to depart Platform ${tr.targetPlatform}`, "info")
      }
      return
    }

    if (tr.status === "READY" && !tr.held) {
      // switch onto departure route and request it (auto mode sets it)
      const depId = `DEP_P${tr.targetPlatform}`
      if (tr.routeId !== depId) {
        const dep = this.layout.routes[depId]
        // preserve head physical position (mid platform)
        const platRange = dep.ranges.find((r) => r.blockId === `PLAT_${tr.targetPlatform}`)!
        const newS = platRange.start + (platRange.end - platRange.start) * 0.62
        tr.assignRoute(dep, newS)
        tr.stopS = null
        tr.status = "DEPARTING"
      }
      if (this.autoMode && !this.activeRoutes.has(depId)) {
        this.setRoute(depId, tr.id)
      }
      return
    }

    // Physics ---------------------------------------------------------------
    const { authority, governing } = this.authorityFor(tr)
    const maxByAspect = this.speedCap(governing, tr.cfg.maxSpeed)
    const distToStop = authority - tr.s
    let target = maxByAspect
    if (tr.emergency) target = 0
    if (tr.held && route.kind !== "ARR") target = 0

    // braking-distance limited target
    if (distToStop <= 0.5) {
      target = 0
    } else {
      const vBrake = Math.sqrt(2 * tr.cfg.brake * Math.max(0, distToStop - 2))
      target = Math.min(target, vBrake)
    }

    const brakeRate = tr.emergency ? tr.cfg.brake * 2.2 : tr.cfg.brake
    if (tr.speed < target) {
      tr.speed = Math.min(target, tr.speed + tr.cfg.accel * dt)
    } else if (tr.speed > target) {
      tr.speed = Math.max(target, tr.speed - brakeRate * dt)
    }
    if (tr.speed < 0) tr.speed = 0

    tr.s += tr.speed * dt

    if (tr.status === "APPROACHING" && tr.s > this.scanSForX(route, this.layout.signals.HL.at.x)) {
      tr.status = "ARRIVING"
    }

    // departure completion
    if (route.kind === "DEP" && tr.s - tr.length > route.poly.length + 20) {
      tr.finished = true
      tr.status = "CLEARED"
      this.releaseRoute(route.id)
      this.addLog(`Train ${tr.number} cleared the section — route released`, "route")
    }
  }

  // ------------------------------------------------------------------ update
  update(realDt: number) {
    if (this.paused) return
    const dt = Math.min(0.05, realDt) * this.speedMul
    this.time += dt

    this.tryProcessSpawnQueue()
    this.recomputeOccupancy()

    // animate points
    for (const pt of Object.values(this.points)) {
      if (pt.moving) {
        const goal = pt.target === "REVERSE" ? 1 : 0
        if (pt.anim < goal) pt.anim = Math.min(goal, pt.anim + POINT_SPEED * dt)
        else pt.anim = Math.max(goal, pt.anim - POINT_SPEED * dt)
        if (Math.abs(pt.anim - goal) < 0.001) {
          pt.anim = goal
          pt.moving = false
          pt.state = pt.target
        }
      }
    }

    this.recomputeSignals()

    // update the "locked" confirmation flag once all points settle
    for (const [rid, ar] of this.activeRoutes) {
      const route = this.layout.routes[rid]
      if (!ar.locked && this.pointsInPlace(route)) {
        ar.locked = true
        this.addLog(`Route ${rid} LOCKED — signal cleared`, "route")
      }
    }

    // auto-set arrival routes for approaching trains
    if (this.autoMode) {
      for (const tr of this.trains) {
        if (tr.ai) continue
        if (tr.status === "APPROACHING" && !this.closedPlatforms.has(tr.targetPlatform)) {
          const rid = `ARR_P${tr.targetPlatform}`
          if (!this.activeRoutes.has(rid)) {
            const res = this.setRoute(rid, tr.id)
            if (res.ok) this.addLog(`AUTO route ${rid} set for Train ${tr.number}`, "route")
          }
        }
      }
    }

    this.updateAiTraffic(dt)

    for (const tr of this.trains) {
      if (tr.ai) this.updateAiTrain(tr, dt)
      else this.updateTrain(tr, dt)
    }

    // remove finished trains
    const before = this.trains.length
    this.trains = this.trains.filter((t) => !t.finished)
    if (this.trains.length !== before) this.recomputeOccupancy()

    // expire release animations + stale refusal
    this.releasing = this.releasing.filter((r) => this.time <= r.until)
    if (this.refusal && this.time > this.refusal.flashUntil + 3) this.refusal = null
  }

  // ------------------------------------------------------------ AI traffic
  private aiLineTrains(lineId: string): Train[] {
    return this.trains
      .filter((t) => t.ai && t.line === lineId)
      .sort((a, b) => a.s - b.s)
  }

  private updateAiTraffic(dt: number) {
    if (!this.aiEnabled) return
    for (const tl of this.layout.throughLines) {
      this.aiTimers[tl.id] -= dt
      if (this.aiTimers[tl.id] > 0) continue
      // only inject a new service when the entry end is clear
      const onLine = this.aiLineTrains(tl.id)
      const tail = onLine[0] // smallest s == closest to entry
      const clearForEntry = !tail || tail.s > tail.length + 90
      if (onLine.length >= 4 || !clearForEntry) {
        this.aiTimers[tl.id] = 1.2
        continue
      }
      this.spawnAiTrain(tl)
      this.aiTimers[tl.id] = 4 + Math.random() * 5
    }
  }

  private spawnAiTrain(tl: ThroughLine) {
    // Freight is heavier/slower and rarer than passenger through services.
    const roll = Math.random()
    const type: TrainType = roll < 0.28 ? "FREIGHT" : roll < 0.72 ? "PASSENGER" : "EXPRESS"
    this.aiCounter += 1
    const num = String(this.aiCounter)
    const tr = new Train(num, type, 0, tl.dir === "UP" ? "LEFT" : "RIGHT")
    tr.assignPoly(tl.poly, tl.id, 0)
    tr.status = "RUNNING_THROUGH"
    const preset = TRAIN_PRESETS[type]
    // cruise a little under line speed, with slight per-service variation
    tr.cruise = preset.maxSpeed * (0.55 + Math.random() * 0.2)
    tr.speed = tr.cruise * 0.6
    this.trains.push(tr)
  }

  private updateAiTrain(tr: Train, dt: number) {
    if (!tr.poly || !tr.line) return
    const lineLen = tr.poly.length
    let target = tr.cruise

    // follow the train ahead (next higher arc-length) on the same line
    let leader: Train | null = null
    for (const other of this.trains) {
      if (other === tr || !other.ai || other.line !== tr.line) continue
      if (other.s > tr.s && (!leader || other.s < leader.s)) leader = other
    }
    if (leader) {
      const gap = leader.s - leader.length - tr.s
      const safe = 70
      if (gap < safe) {
        target = Math.max(0, tr.cruise * (gap / safe))
      }
    }

    if (tr.speed < target) tr.speed = Math.min(target, tr.speed + tr.cfg.accel * dt)
    else if (tr.speed > target) tr.speed = Math.max(target, tr.speed - tr.cfg.brake * dt)
    if (tr.speed < 0) tr.speed = 0
    tr.s += tr.speed * dt

    // clear the line once the whole train is past the far end
    if (tr.s - tr.length > lineLen + 30) {
      tr.finished = true
    }
  }

  // --------------------------------------------------------- platform status
  platformStatus(k: number): PlatformStatus {
    if (this.closedPlatforms.has(k)) return "CLOSED"
    const tr = this.trains.find((t) => t.targetPlatform === k)
    if (!tr) return "EMPTY"
    switch (tr.status) {
      case "APPROACHING":
      case "ARRIVING":
        return "ARRIVING"
      case "DWELLING":
        return "BOARDING"
      case "READY":
        return "READY"
      case "DEPARTING":
        return "DEPARTING"
      default:
        return "OCCUPIED"
    }
  }

  // ------------------------------------------------------------ operator ctl
  setPlatformClosed(k: number, closed: boolean) {
    if (closed) this.closedPlatforms.add(k)
    else this.closedPlatforms.delete(k)
    this.addLog(`Platform ${k} ${closed ? "CLOSED" : "OPENED"} by dispatcher`, "warn")
  }

  holdTrain(id: string, held: boolean) {
    const tr = this.trains.find((t) => t.id === id)
    if (tr) {
      tr.held = held
      this.addLog(`Train ${tr.number} ${held ? "HELD" : "RELEASED"}`, "warn")
    }
  }

  emergencyStop(id: string, on: boolean) {
    const tr = this.trains.find((t) => t.id === id)
    if (tr) {
      tr.emergency = on
      this.addLog(`Train ${tr.number} EMERGENCY BRAKE ${on ? "APPLIED" : "RELEASED"}`, on ? "error" : "info")
    }
  }

  removeTrain(id: string) {
    const tr = this.trains.find((t) => t.id === id)
    if (!tr) return
    for (const [rid, ar] of this.activeRoutes) if (ar.trainId === id) this.releaseRoute(rid)
    this.trains = this.trains.filter((t) => t.id !== id)
    this.addLog(`Train ${tr.number} removed from simulation`, "warn")
  }

  reset() {
    this.trains = []
    this.activeRoutes.clear()
    this.spawnQueue = []
    this.closedPlatforms.clear()
    this.releasing = []
    for (const id of Object.keys(this.points)) {
      this.points[id] = { state: "NORMAL", target: "NORMAL", anim: 0, moving: false, lockedBy: null }
    }
    for (const tl of this.layout.throughLines) this.aiTimers[tl.id] = 1 + Math.random() * 2
    this.time = 10 * 3600 + 20 * 60
    this.refusal = null
    this.log = []
    this.addLog("Simulation reset", "warn")
    this.addLog("Through lines live — AI services running.", "info")
  }
}
