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
  TrainType,
} from "./types"

interface PointRuntime {
  state: "NORMAL" | "REVERSE"
  target: "NORMAL" | "REVERSE"
  anim: number
  moving: boolean
  lockedBy: string | null
}

interface ActiveRoute {
  routeId: string
  trainId: string | null
  entered: boolean
  setAt: number
  locked: boolean
}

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

export interface AudioEvent {
  kind: "HORN_ARRIVE" | "HORN_DEPART"
  trainId: string
  at: number
}

const SAFETY = 14
const POINT_SPEED = 2.6

const SPEED_CAP: Record<string, number> = {
  mainline: 89,
  approach: 89,
  throat: 17,
  lead: 17,
  crossover: 17,
  platform: 33,
}

export class Engine {
  layout: Layout
  trains: Train[] = []
  points: Record<string, PointRuntime> = {}
  signalAspect: Record<string, SignalAspect> = {}
  activeRoutes: Map<string, ActiveRoute> = new Map()
  occupancy: Record<string, string[]> = {}

  time = 10 * 3600 + 20 * 60
  paused = false
  speedMul = 1
  night = false
  overrideMode = false
  autoMode = true

  log: LogEntry[] = []
  refusal: Refusal | null = null
  releasing: ReleaseAnim[] = []
  audioEvents: AudioEvent[] = []
  private trainCounter = 12900
  private spawnQueue: { type: TrainType; platform: number; dir: "LEFT" | "RIGHT"; through?: boolean }[] = []
  closedPlatforms: Set<number> = new Set()
  private autoSpawnTimer = 8

  constructor() {
    this.layout = buildLayout()
    for (const id of Object.keys(this.layout.points)) {
      this.points[id] = { state: "NORMAL", target: "NORMAL", anim: 0, moving: false, lockedBy: null }
    }
    for (const id of Object.keys(this.layout.signals)) this.signalAspect[id] = "RED"
    this.addLog("System initialised — Railway Interlocking Simulation Jn", "info")
    this.addLog("Interlocking online. Awaiting dispatcher input.", "info")
    this.addLog("Up Main & Down Main lines connected to 6 platforms via interlocking.", "info")
    this.setupDefaultScenario()
  }

  private setupDefaultScenario() {
    this.autoMode = false
    this.trains = []
    this.activeRoutes.clear()
    this.spawnQueue = []
    this.closedPlatforms.clear()
    this.releasing = []
    this.audioEvents = []

    for (const id of Object.keys(this.points)) {
      const pt = this.points[id]
      pt.target = pt.state
      pt.moving = false
      pt.lockedBy = null
      pt.anim = pt.state === "REVERSE" ? 1 : 0
    }

    const safeStates: Record<string, "NORMAL" | "REVERSE"> = {
      PU_A: "REVERSE",
      PU_B: "NORMAL",
      PU_X: "NORMAL",
      PD_A: "NORMAL",
      PD_B: "NORMAL",
      PD_X: "NORMAL",
      RU_B: "NORMAL",
      RU_A: "NORMAL",
      RU_X: "NORMAL",
      RD_B: "NORMAL",
      RD_A: "NORMAL",
      RD_X: "NORMAL",
    }
    for (const [id, state] of Object.entries(safeStates)) {
      const pt = this.points[id]
      if (!pt) continue
      pt.state = state
      pt.target = state
      pt.anim = state === "REVERSE" ? 1 : 0
      pt.moving = false
    }

    const dep3 = this.layout.routes["DEP_U_P3"]
    const departing = new Train(this.nextTrainNumber("PASSENGER"), "PASSENGER", 3, "LEFT")
    const platRange3 = dep3.ranges.find((r) => r.blockId === "PLAT_3")!
    departing.assignRoute(dep3, platRange3.start + (platRange3.end - platRange3.start) * 0.72)
    departing.status = "DEPARTING"
    departing.speed = 4
    this.trains.push(departing)
    const depRes = this.setRoute(dep3.id, departing.id)
    if (!depRes.ok) {
      this.addLog(`Failed to set departure route ${dep3.id} — ${depRes.reason}`, "error")
    }
    const activeDep = this.activeRoutes.get(dep3.id)
    if (activeDep) activeDep.locked = true
    this.audioEvents.push({ kind: "HORN_DEPART", trainId: departing.id, at: this.time })

    const arr4 = this.layout.routes["ARR_U_P4"]
    const waitingTrain = new Train(this.nextTrainNumber("PASSENGER"), "PASSENGER", 4, "LEFT")
    const homeSigX = this.layout.signals["HL_UP"].at.x
    const homeS = this.scanSForX(arr4, homeSigX) - SAFETY
    waitingTrain.assignRoute(arr4, Math.max(12, homeS - 18))
    waitingTrain.status = "APPROACHING"
    waitingTrain.speed = 0
    this.trains.push(waitingTrain)

    const dep5 = this.layout.routes["DEP_U_P5"]
    const platform5 = new Train(this.nextTrainNumber("PASSENGER"), "PASSENGER", 5, "LEFT")
    const platRange5 = dep5.ranges.find((r) => r.blockId === "PLAT_5")!
    platform5.assignRoute(dep5, platRange5.start + (platRange5.end - platRange5.start) * 0.5)
    platform5.status = "READY"
    platform5.held = true
    platform5.speed = 0
    this.trains.push(platform5)

    const dep6 = this.layout.routes["DEP_U_P6"]
    const platform6 = new Train(this.nextTrainNumber("PASSENGER"), "PASSENGER", 6, "LEFT")
    const platRange6 = dep6.ranges.find((r) => r.blockId === "PLAT_6")!
    platform6.assignRoute(dep6, platRange6.start + (platRange6.end - platRange6.start) * 0.5)
    platform6.status = "READY"
    platform6.held = true
    platform6.speed = 0
    this.trains.push(platform6)

    this.recomputeOccupancy()
    this.recomputeSignals()

    this.addLog(
      "Default station scenario loaded — Platform 1 boarding, Platform 3 departing, and one train waiting at the outer home signal.",
      "info",
    )
  }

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

  private recomputeOccupancy() {
    const occ: Record<string, string[]> = {}
    for (const id of Object.keys(this.layout.blocks)) occ[id] = []
    for (const tr of this.trains) {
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

    if (route.kind === "ARR" && route.platform > 0 && this.closedPlatforms.has(route.platform) && !force) {
      return this.refuse(routeId, `Platform ${route.platform} is CLOSED`)
    }

    const locked = this.lockedBlocks()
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
    for (const pr of route.points) {
      const pt = this.points[pr.id]
      if (pt.lockedBy && pt.lockedBy !== routeId && !force) {
        return this.refuse(routeId, `Point ${pr.id} locked by ${pt.lockedBy}`, { pointId: pr.id })
      }
    }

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

  // ------------------------------------------------------------- signalling
  private aspectFor(signalId: string): SignalAspect {
    const sig = this.layout.signals[signalId]
    if (!sig) return "RED"

    if (signalId === "HL_UP") return this.homeAspect("UP")
    if (signalId === "DL_UP") return this.distantFrom(this.homeAspect("UP"))

    if (signalId === "HL_DN") return this.homeAspect("DOWN")
    if (signalId === "DL_DN") return this.distantFrom(this.homeAspect("DOWN"))

    const mUp = signalId.match(/^P(\d)_OUT$/)
    if (mUp) return this.starterAspect(Number(mUp[1]), "UP")

    const mDn = signalId.match(/^P(\d)_IN$/)
    if (mDn) return this.starterAspect(Number(mDn[1]), "DOWN")

    if (signalId === "XR_UP") return this.homeAspect("UP_EXIT")
    if (signalId === "XR_DN") return this.homeAspect("DN_EXIT")
    return "RED"
  }

  private homeAspect(dir: "UP" | "DOWN" | "UP_EXIT" | "DN_EXIT"): SignalAspect {
    const dirPrefix = dir === "UP" || dir === "UP_EXIT" ? "U" : "D"
    const kind = dir.includes("EXIT") ? "DEP" : "ARR"
    let foundActive = false
    for (const [rid, ar] of this.activeRoutes) {
      const route = this.layout.routes[rid]
      if (dir === "UP" && !(route.kind === "ARR" || route.kind === "THRU") ) continue
      if (dir === "DOWN" && !(route.kind === "ARR" || route.kind === "THRU") ) continue
      if (dir === "UP_EXIT" && !(route.kind === "DEP" || route.kind === "THRU")) continue
      if (dir === "DN_EXIT" && !(route.kind === "DEP" || route.kind === "THRU")) continue
      if (route.dir !== (dir.includes("UP") ? "UP" : "DOWN")) continue
      if (!this.pointsInPlace(route)) return "RED"
      for (const b of route.blocks) {
        const occ = this.blockOccupiedBy(b, ar.trainId ?? undefined)
        if (occ) return "RED"
      }
      foundActive = true
    }
    return foundActive ? "YELLOW" : "RED"
  }

  private starterAspect(k: number, dir: "UP" | "DOWN"): SignalAspect {
    const rid = `DEP_${dir === "UP" ? "U" : "D"}_P${k}`
    if (!this.activeRoutes.has(rid)) return "RED"
    const route = this.layout.routes[rid]
    if (!this.pointsInPlace(route)) return "RED"
    for (const b of route.blocks) {
      if (b === `PLAT_${k}`) continue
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

  // ----------------------------------------------------------------- trains
  private nextTrainNumber(type: TrainType): string {
    this.trainCounter += type === "FREIGHT" ? 41 : 2
    return String(this.trainCounter)
  }

  spawnTrain(type: TrainType, platform: number, dir: "LEFT" | "RIGHT" = "LEFT") {
    this.spawnQueue.push({ type, platform, dir })
    const dirTxt = dir === "LEFT" ? "from West" : "from East"
    const targetTxt = platform === 0 ? "through" : `→ Platform ${platform}`
    this.addLog(`Spawn requested — ${type} ${targetTxt} (${dirTxt})`, "info")
  }

  private tryProcessSpawnQueue() {
    if (this.spawnQueue.length === 0) return
    const job = this.spawnQueue[0]
    // Check if entry is clear
    const approachClear = job.dir === "LEFT"
      ? !this.blockOccupiedBy("AL_UP1") && !this.blockOccupiedBy("AL_UP2")
      : !this.blockOccupiedBy("AR_DN1") && !this.blockOccupiedBy("AR_DN2")
    if (!approachClear) return
    this.spawnQueue.shift()!
    const num = this.nextTrainNumber(job.type)
    const tr = new Train(num, job.type, job.platform, job.dir)
    const isThrough = job.platform === 0
    const routeId = isThrough
      ? (job.dir === "LEFT" ? "THRU_UP" : "THRU_DN")
      : (job.dir === "LEFT" ? `ARR_U_P${job.platform}` : `ARR_D_P${job.platform}`)
    const route = this.layout.routes[routeId]
    tr.assignRoute(route, 6)
    if (isThrough) {
      tr.status = "RUNNING_THROUGH"
      tr.stopS = null
    } else {
      tr.status = "APPROACHING"
    }
    tr.totalDwell = job.type === "FREIGHT" ? 16 : 22
    this.trains.push(tr)
    const entry = job.dir === "LEFT" ? "Home HL_UP" : "Home HL_DN"
    this.addLog(`Train ${num} (${job.type}) entered section — approaching ${entry}`, "info")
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

  private blockSpeedCapFor(tr: Train): number {
    if (!tr.routeId || !tr.poly) return 100
    const route = this.layout.routes[tr.routeId]
    if (!route) return 100
    const head = tr.s
    let minCap = 89
    for (const r of route.ranges) {
      if (head >= r.start - 5 && head <= r.end + 5) {
        const blk = this.layout.blocks[r.blockId]
        if (blk) {
          const cap = SPEED_CAP[blk.kind] ?? 89
          if (cap < minCap) minCap = cap
        }
      }
    }
    return minCap
  }

  private authorityFor(tr: Train): { authority: number; governing: SignalAspect; homeSigId: string; starterSigId: string | null } {
    const route = this.layout.routes[tr.routeId!]
    if (!route) return { authority: tr.s, governing: "RED", homeSigId: "", starterSigId: null }

    let governing: SignalAspect = "GREEN"
    let authority = route.poly.length + 40
    let homeSigId = route.dir === "UP" ? "HL_UP" : "HL_DN"
    let starterSigId: string | null = null

    if (route.kind === "ARR" || route.kind === "THRU") {
      const sigId = route.dir === "UP" ? "HL_UP" : "HL_DN"
      homeSigId = sigId
      const homeSig = this.layout.signals[sigId]
      const homeS = this.scanSForX(route, homeSig.at.x) - SAFETY
      const active = this.activeRoutes.has(route.id) && this.pointsInPlace(route)
      if (!active || this.signalAspect[sigId] === "RED") {
        governing = "RED"
        if (tr.s < homeS) authority = homeS
        else authority = tr.stopS ?? route.poly.length
      } else {
        governing = this.signalAspect[sigId]
        authority = tr.stopS ?? route.poly.length
      }
    } else if (route.kind === "DEP") {
      const sigId = route.dir === "UP" ? `P${route.platform}_OUT` : `P${route.platform}_IN`
      starterSigId = sigId
      const sig = this.layout.signals[sigId]
      const starterS = this.scanSForX(route, sig.at.x)
      const depActive = this.activeRoutes.has(route.id) && this.pointsInPlace(route)
      const asp = this.signalAspect[sigId]
      if (!depActive || asp === "RED") {
        governing = "RED"
        authority = Math.max(tr.s, starterS - SAFETY)
      } else {
        governing = asp
        authority = route.poly.length + 40
      }
    }

    for (const r of route.ranges) {
      if (r.start <= tr.s) continue
      const occ = this.blockOccupiedBy(r.blockId, tr.id)
      if (occ) {
        authority = Math.min(authority, r.start - SAFETY)
        governing = "RED"
      }
    }
    return { authority, governing, homeSigId, starterSigId }
  }

  private speedCap(aspect: SignalAspect, maxSpeed: number): number {
    switch (aspect) {
      case "GREEN":
        return maxSpeed
      case "DOUBLE_YELLOW":
        return maxSpeed * 0.7
      case "YELLOW":
        return maxSpeed * 0.5
      case "RED":
        return maxSpeed * 0.42
    }
  }

  private updateTrain(tr: Train, dt: number) {
    if (!tr.poly || !tr.routeId) return
    const route = this.layout.routes[tr.routeId]

    // ---------------- Arrival stop detection ----------------
    if (route.kind === "ARR" && (tr.status === "APPROACHING" || tr.status === "ARRIVING")) {
      if (tr.stopS != null && tr.s >= tr.stopS - 2 && tr.speed < 3) {
        tr.status = "DWELLING"
        tr.dwellRemaining = tr.totalDwell
        tr.speed = 0
        this.addLog(`Train ${tr.number} arrived & stopped at Platform ${tr.targetPlatform}`, "info")
        this.audioEvents.push({ kind: "HORN_ARRIVE", trainId: tr.id, at: this.time })
        this.releaseRoute(route.id)
      }
    }

    // ---------------- Dwell handling ----------------
    if (tr.status === "DWELLING") {
      tr.speed = 0
      if (!tr.held) tr.dwellRemaining -= dt
      if (tr.dwellRemaining <= 0) {
        tr.status = "READY"
        this.addLog(`Train ${tr.number} ready to depart Platform ${tr.targetPlatform}`, "info")
      }
      return
    }

    // ---------------- Ready -> Departing transition ----------------
    if (tr.status === "READY" && !tr.held) {
      const depId = route.dir === "UP" ? `DEP_U_P${tr.targetPlatform}` : `DEP_D_P${tr.targetPlatform}`
      if (tr.routeId !== depId) {
        const dep = this.layout.routes[depId]
        const platRange = dep.ranges.find((r) => r.blockId === `PLAT_${tr.targetPlatform}`)!
        const stopRatio = route.dir === "UP" ? 0.62 : 0.38
        const newS = platRange.start + (platRange.end - platRange.start) * stopRatio
        tr.assignRoute(dep, newS)
        tr.stopS = null
        tr.status = "DEPARTING"
        this.audioEvents.push({ kind: "HORN_DEPART", trainId: tr.id, at: this.time })
      }
      if (this.autoMode && !this.activeRoutes.has(depId)) {
        this.setRoute(depId, tr.id)
      }
      return
    }

    // ---------------- Through trains: clear when past end ----------------
    if (route.kind === "THRU") {
      if (tr.s - tr.length > route.poly.length + 20) {
        tr.finished = true
        tr.status = "CLEARED"
        this.releaseRoute(route.id)
        this.addLog(`Train ${tr.number} ran through and cleared the section`, "route")
      }
    }

    // ---------------- Physics ----------------
    const { authority, governing } = this.authorityFor(tr)
    const blockCap = this.blockSpeedCapFor(tr)
    const sigCap = this.speedCap(governing, tr.cfg.maxSpeed)
    const maxByLimits = Math.min(blockCap, sigCap)
    const distToStop = authority - tr.s
    let target = maxByLimits
    if (tr.emergency) target = 0
    if (tr.held && route.kind !== "ARR") target = 0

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

    // ---------------- Status transitions ----------------
    const homeSig = route.dir === "UP" ? "HL_UP" : "HL_DN"
    if (tr.status === "APPROACHING" && this.layout.signals[homeSig]) {
      const hx = this.layout.signals[homeSig].at.x
      if (tr.s > this.scanSForX(route, hx)) {
        tr.status = "ARRIVING"
      }
    }

    // ---------------- Departure completion ----------------
    if (route.kind === "DEP" && tr.s - tr.length > route.poly.length + 20) {
      tr.finished = true
      tr.status = "CLEARED"
      this.releaseRoute(route.id)
      this.addLog(`Train ${tr.number} cleared the section — route released`, "route")
    }
  }

  // ----------------------------------------------------------------- update
  update(realDt: number) {
    if (this.paused) return
    const dt = Math.min(0.05, realDt) * this.speedMul
    this.time += dt

    this.tryProcessSpawnQueue()
    this.recomputeOccupancy()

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

    for (const [rid, ar] of this.activeRoutes) {
      const route = this.layout.routes[rid]
      if (!ar.locked && this.pointsInPlace(route)) {
        ar.locked = true
        this.addLog(`Route ${rid} LOCKED — signal cleared`, "route")
      }
    }

    if (this.autoMode) {
      for (const tr of this.trains) {
        if ((tr.status === "APPROACHING" || tr.status === "RUNNING_THROUGH") && (tr.targetPlatform === 0 || !this.closedPlatforms.has(tr.targetPlatform))) {
          const rid = tr.routeId
          if (rid && !this.activeRoutes.has(rid)) {
            const res = this.setRoute(rid, tr.id)
            if (res.ok) this.addLog(`AUTO route ${rid} set for Train ${tr.number}`, "route")
          }
        }
      }
    }

    for (const tr of this.trains) {
      this.updateTrain(tr, dt)
    }

    const before = this.trains.length
    this.trains = this.trains.filter((t) => !t.finished)
    if (this.trains.length !== before) this.recomputeOccupancy()

    this.releasing = this.releasing.filter((r) => this.time <= r.until)
    if (this.refusal && this.time > this.refusal.flashUntil + 3) this.refusal = null
  }

  // ----------------------------------------------------------- platform status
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

  // ------------------------------------------------------------- operator ctl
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
    this.time = 10 * 3600 + 20 * 60
    this.refusal = null
    this.log = []
    this.addLog("Simulation reset", "warn")
    this.addLog("Up Main & Down Main lines connected to 6 platforms via interlocking.", "info")
    this.setupDefaultScenario()
  }
}
