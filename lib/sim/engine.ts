import { buildLayout, EAST, WEST, WORLD_W, exitNode, nextSegment, pointAtNode, signalAtNode } from "./layout"
import { Interlocking, type RouteCheck } from "./interlocking"
import { Train, TRAIN_PRESETS } from "./train"
import type { Destination, Direction, Layout, LogEntry, LogLevel, RouteDef, TrainType } from "./types"

/** Fixed step, so the same commands at the same times always give the same result. */
export const STEP = 0.05
const START_TIME = 10 * 3600
const SIGNAL_STANDOFF = 12
const CREEP = 0.3
const KMH = 3.6

export interface Decision {
  seq: number
  ok: boolean
  title: string
  lines: string[]
  sections: string[]
  points: string[]
  route: string | null
}

export interface TrainReport {
  state: string
  reason: string
  tone: "moving" | "waiting" | "stopped" | "idle"
}

interface PendingTrain { id: string; type: TrainType; dir: Direction; destination: Destination }

interface Ahead {
  /** Distance the train may still travel. */
  authority: number
  /** Next signal the front will meet, if any. */
  signal: string | null
  signalDistance: number
  limit: "signal" | "buffer" | "station-stop" | "none"
  /** Lower speed limits coming up inside the authority. */
  slowdowns: { distance: number; speed: number }[]
}

export class Engine {
  readonly layout: Layout = buildLayout()
  interlocking!: Interlocking
  trains: Train[] = []
  pending: PendingTrain[] = []
  log: LogEntry[] = []
  /** Locomotive classes of trains that have just started from a platform, waiting for the horn to be played. */
  hornQueue: string[] = []
  decision: Decision | null = null

  time = START_TIME
  started = false
  paused = true
  speedMul = 4
  autoRouting = false
  /** Trains that have left the station limits. */
  departed = 0
  refusals = 0

  private backlog = 0
  private trainCounts: Partial<Record<TrainType, number>> = {}
  private logSeq = 0
  private decisionSeq = 0
  private autoClock = 0

  constructor() {
    this.setup()
  }

  private setup() {
    this.trains = []
    this.pending = []
    this.log = []
    this.hornQueue = []
    this.decision = null
    this.time = START_TIME
    this.started = false
    this.paused = true
    this.departed = 0
    this.refusals = 0
    this.backlog = 0
    this.trainCounts = {}
    this.logSeq = 0
    this.autoClock = 0
    this.interlocking = new Interlocking(this.layout, (m, l) => this.addLog(m, l))
    this.addLog("Interlocking initialised. All points NORMAL, all controlled signals at danger.")

    this.placeStanding("PASSENGER", "PF1", "UP")
    this.placeStanding("LOCO", "LS1", "DOWN").parked = true
    this.placeStanding("FREIGHT", "GS1", "UP").parked = true
    this.introduceTrain("EXPRESS", "UP", "PF2")
    this.admitPending()
    this.refresh(0)
  }

  reset() {
    const { speedMul, autoRouting } = this
    this.setup()
    this.speedMul = speedMul
    this.autoRouting = autoRouting
  }

  start() {
    this.paused = false
    if (this.started) return
    this.started = true
    this.addLog("Simulation started.")
  }

  addLog(msg: string, level: LogLevel = "info") {
    if (level === "refused") this.refusals++
    this.log.push({ id: ++this.logSeq, t: this.clock(), msg, level })
    if (this.log.length > 400) this.log.shift()
  }

  clock(): string {
    const s = Math.floor(this.time) % 86400
    return [s / 3600, (s % 3600) / 60, s % 60].map((n) => String(Math.floor(n)).padStart(2, "0")).join(":")
  }

  private decide(ok: boolean, title: string, lines: string[], sections: string[] = [], points: string[] = [], route: string | null = null) {
    this.decision = { seq: ++this.decisionSeq, ok, title, lines, sections, points, route }
  }

  // ─── Operator commands ────────────────────────────────────────────────────

  setRoute(routeId: string): RouteCheck {
    const def = this.layout.routes[routeId]
    const result = this.interlocking.setRoute(routeId)
    if (result.ok) {
      const moves = result.pointsToMove.map((p) => `${p.id} to ${p.position}`)
      this.decide(true, `Route ${def.label} accepted`, [
        moves.length ? `Moving ${moves.join(", ")}. ${def.entry} clears once they are detected and locked.`
          : `Points already lie correctly. ${def.entry} clears once they are locked.`,
      ])
      this.wakeTrainFor(def)
      this.refresh(0)
    } else {
      this.decide(false, `Route ${def.label} rejected`, result.blockers.map((b) => b.message),
        result.blockers.flatMap((b) => b.sections ?? []), result.blockers.flatMap((b) => b.point ?? []), routeId)
    }
    return result
  }

  cancelRoute(routeId: string) {
    const r = this.interlocking.cancelRoute(routeId)
    this.decide(r.ok, r.ok ? "Route cancellation" : "Cancellation refused", [r.message])
    return r
  }

  operatePoint(id: string) {
    const r = this.interlocking.operatePoint(id)
    this.decide(r.ok, r.ok ? `Point ${id} operated` : `Point ${id} refused`, [r.message], [], r.ok ? [] : [id])
    return r
  }

  setRoadBlocked(road: string, blocked: boolean) {
    if (blocked) this.interlocking.blockedRoads.add(road)
    else this.interlocking.blockedRoads.delete(road)
    this.addLog(`${road} ${blocked ? "blocked to new arrivals" : "reopened"} by operator.`, "warn")
  }

  /** A train offered by the neighbouring station. It enters once the approach is clear. */
  introduceTrain(type: TrainType, dir: Direction, destination: Destination): string {
    const id = this.nextTrainName(type)
    this.pending.push({ id, type, dir, destination })
    this.addLog(`${TRAIN_PRESETS[type].name} ${id} offered from the ${dir === "UP" ? "west" : "east"} for ${this.destinationName(destination)}.`)
    return id
  }

  /** Destinations reachable from where the train is now, by the signals it can reach. */
  destinationsFor(train: Train): Destination[] {
    const road = this.berthedRoad(train)
    if (road) {
      if (train.speed > 0) return [train.dir === "UP" ? EAST : WEST]
      return [EAST, WEST].filter((d) => this.routesFromRoad(road).some((r) => r.destination === d))
    }
    const signal = this.lookAhead(train).signal
    const kind = signal && this.layout.signals[signal].kind
    if (kind !== "home") return train.destination ? [train.destination] : []
    return this.arrivalDestinations(train.dir)
  }

  arrivalDestinations(dir: Direction): Destination[] {
    const home = dir === "UP" ? "S1" : "S2"
    const roads = Object.keys(this.layout.roads).filter((r) => this.layout.routes[`${home}-${r}`])
    return [...roads, dir === "UP" ? EAST : WEST]
  }

  assignDestination(trainId: string, destination: Destination): { ok: boolean; message: string } {
    const train = this.trains.find((t) => t.id === trainId)
    if (!train) return { ok: false, message: "Train not found." }
    if (!this.destinationsFor(train).includes(destination)) {
      return { ok: false, message: `${trainId} cannot reach ${this.destinationName(destination)} from here.` }
    }
    train.destination = destination
    train.parked = false
    this.addLog(`${trainId} booked to ${this.destinationName(destination)}.`)
    const wantDir: Direction | null = this.berthedRoad(train) ? (destination === EAST ? "UP" : "DOWN") : null
    if (wantDir && wantDir !== train.dir) this.changeEnds(train)
    return { ok: true, message: "" }
  }

  holdTrain(id: string, held: boolean) {
    const t = this.trains.find((x) => x.id === id)
    if (!t) return
    t.held = held
    this.addLog(`${id} ${held ? "held by operator" : "released to proceed on signals"}.`, held ? "warn" : "info")
  }

  emergencyStop(id: string, on: boolean) {
    const t = this.trains.find((x) => x.id === id)
    if (!t) return
    t.emergency = on
    this.addLog(`${id} emergency brake ${on ? "applied" : "released"}.`, "warn")
  }

  setTrainSpeed(id: string, kmh: number) {
    const t = this.trains.find((x) => x.id === id)
    if (t) t.speedLimit = Math.max(10, Math.min(t.cfg.maxSpeed, kmh))
  }

  /** Simulation convenience: lifts a train off the diagram and drops the route it was using. */
  removeTrain(id: string) {
    const t = this.trains.find((x) => x.id === id)
    if (!t) return
    this.trains = this.trains.filter((x) => x !== t)
    this.interlocking.discardRoutesUsing(this.sectionsUnder(t))
    this.addLog(`${id} removed from the simulation, with any route it was using.`, "warn")
    this.refresh(0)
  }

  // ─── Queries ──────────────────────────────────────────────────────────────

  destinationName(d: Destination): string {
    if (d === EAST) return "East line"
    if (d === WEST) return "West line"
    const road = this.layout.roads[d]
    return road.platform ? `Platform ${road.platform}` : road.name
  }

  sectionsUnder(train: Train): Set<string> {
    return new Set(train.occupiedSegments(this.layout).map((s) => this.layout.segments[s].section))
  }

  /** Road the train is standing in, only if all of it is inside. */
  berthedRoad(train: Train): string | null {
    const under = [...this.sectionsUnder(train)]
    if (under.length !== 1) return null
    return Object.values(this.layout.roads).find((r) => r.section === under[0])?.id ?? null
  }

  private atPlatform(train: Train): boolean {
    const road = this.berthedRoad(train)
    return road !== null && this.layout.roads[road].platform !== null
  }

  trainIn(section: string): Train | null {
    return this.trains.find((t) => this.sectionsUnder(t).has(section)) ?? null
  }

  private routesFromRoad(road: string): RouteDef[] {
    const section = this.layout.roads[road].section
    return Object.values(this.layout.routes).filter((r) => {
      const entry = this.layout.signals[r.entry]
      return entry.kind !== "home" && entry.approach.includes(section)
    })
  }

  /** Read the line ahead exactly as the points lie and the signals show. */
  lookAhead(train: Train): Ahead {
    const { layout, interlocking } = this
    const { segment, offset } = train.front(layout)
    let distance = layout.segments[segment].poly.length - offset
    let seg = segment
    const out: Ahead = { authority: Infinity, signal: null, signalDistance: Infinity, limit: "none", slowdowns: [] }
    const stop = (at: number, limit: Ahead["limit"]) => {
      out.authority = Math.max(0, at)
      out.limit = limit
    }
    for (let guard = 0; guard < 60; guard++) {
      const node = exitNode(layout, seg, train.dir)
      const signal = signalAtNode(layout, node, train.dir)
      if (signal && signal.kind !== "distant") {
        if (!out.signal) {
          out.signal = signal.id
          out.signalDistance = distance
        }
        const road = layout.roads[train.destination ?? ""]
        if (road && road.section === layout.segments[seg].section) {
          stop(distance - SIGNAL_STANDOFF, "station-stop")
          return out
        }
        if (interlocking.aspects[signal.id] === "RED") {
          stop(distance - SIGNAL_STANDOFF, "signal")
          return out
        }
      }
      const next = nextSegment(layout, seg, train.dir, (id) => interlocking.points[id].position)
      if (!next) {
        const boundary = Math.abs(layout.nodes[node].at.x - WORLD_W / 2) > WORLD_W / 2
        if (!boundary) stop(distance - 6, "buffer")
        return out
      }
      seg = next
      out.slowdowns.push({ distance, speed: layout.segments[seg].speedLimit / KMH })
      distance += layout.segments[seg].poly.length
    }
    return out
  }

  /** What the train is doing and why, for the operator. */
  report(train: Train): TrainReport {
    const ahead = this.lookAhead(train)
    const berth = this.berthedRoad(train)
    if (train.emergency) return { state: "Emergency stop", reason: "Emergency brake applied by operator.", tone: "stopped" }
    if (train.held) return { state: "Held", reason: "Held by operator. Release it to continue.", tone: "stopped" }
    if (train.speed > 0.05) {
      if (ahead.limit === "signal") {
        return { state: "Running", reason: `May run up to ${ahead.signal}, or the next signal at danger.`, tone: "moving" }
      }
      if (ahead.limit === "station-stop") return { state: "Running", reason: `Will stop in ${this.destinationName(train.destination!)}.`, tone: "moving" }
      return { state: "Running", reason: "Line ahead is clear.", tone: "moving" }
    }
    if (train.parked) return { state: "Stabled", reason: "Give it a destination or set a route from its signal.", tone: "idle" }
    if (train.dwell !== null && train.dwell > 0) {
      return { state: "Station stop", reason: `Ready to leave in ${Math.ceil(train.dwell)} s.`, tone: "waiting" }
    }
    if (ahead.signal) {
      const why = this.interlocking.explainAspect(ahead.signal)
      return {
        state: berth ? "Ready" : "Waiting at signal",
        reason: this.interlocking.aspects[ahead.signal] === "RED" ? `${ahead.signal} is at danger: ${why}` : `${ahead.signal} is off.`,
        tone: "waiting",
      }
    }
    return { state: "Stopped", reason: "At a buffer stop. It can leave in the other direction.", tone: "idle" }
  }

  // ─── Time ─────────────────────────────────────────────────────────────────

  /** Advance by wall-clock seconds, in fixed steps. */
  update(realDt: number) {
    if (this.paused) return
    this.backlog += Math.min(0.25, realDt) * this.speedMul
    while (this.backlog >= STEP) {
      this.backlog -= STEP
      this.step()
    }
  }

  step() {
    this.time += STEP
    this.admitPending()
    for (const t of this.trains) this.moveTrain(t)
    this.removeDeparted()
    this.refresh(STEP)
    if (this.autoRouting) {
      this.autoClock += STEP
      if (this.autoClock >= 1) {
        this.autoClock = 0
        this.runAutoRouting()
      }
    }
  }

  private refresh(dt: number) {
    const occupied = new Set<string>()
    for (const t of this.trains) for (const s of this.sectionsUnder(t)) occupied.add(s)
    const entered = [...occupied].filter((s) => !this.interlocking.occupied.has(s))
    if (this.started) {
      for (const s of entered) this.addLog(`${this.trainIn(s)!.id} entered section ${s}.`)
    }
    this.interlocking.step(dt, this.time, occupied)
  }

  private admitPending() {
    for (const dir of ["UP", "DOWN"] as const) {
      const next = this.pending.find((p) => p.dir === dir)
      if (!next) continue
      const approach = dir === "UP" ? ["TC01", "TC02"] : ["TC22", "TC21"]
      if (approach.some((s) => this.trainIn(s))) continue
      const segment = this.layout.sections[approach[0]].segments[0]
      const train = new Train(next.id, next.type, dir, [segment], 390)
      train.destination = next.destination
      const distance = this.lookAhead(train).authority
      train.speed = Math.min(train.cfg.maxSpeed / KMH, 0.9 * Math.sqrt(2 * train.cfg.brake * distance))
      this.trains.push(train)
      this.pending = this.pending.filter((p) => p !== next)
      this.addLog(`${train.id} approaching from the ${dir === "UP" ? "west" : "east"}, for ${this.destinationName(next.destination)}.`)
    }
  }

  private placeStanding(type: TrainType, road: string, dir: Direction): Train {
    const id = this.nextTrainName(type)
    const segment = this.layout.sections[this.layout.roads[road].section].segments[0]
    const train = new Train(id, type, dir, [segment], 0)
    train.head = this.layout.segments[segment].poly.length - SIGNAL_STANDOFF
    this.trains.push(train)
    this.addLog(`${train.cfg.name} ${id} standing in ${this.destinationName(road)}.`)
    return train
  }

  /** Locomotive class and a running number, e.g. WAP7-1. */
  private nextTrainName(type: TrainType): string {
    const n = (this.trainCounts[type] ?? 0) + 1
    this.trainCounts[type] = n
    return `${TRAIN_PRESETS[type].loco}-${n}`
  }

  private changeEnds(train: Train) {
    train.changeEnds(this.layout)
    this.addLog(`${train.id}: driver changed ends, now facing ${train.dir === "UP" ? "east" : "west"}.`)
  }

  /** A route set from a berth starts a parked train, or turns one that faces the other way. */
  private wakeTrainFor(def: RouteDef) {
    const section = this.layout.signals[def.entry].approach[0]
    const train = this.trainIn(section)
    if (!train) return
    if (def.kind === "departure") {
      if (train.speed > 0 || !this.berthedRoad(train)) return
      if (train.dir !== def.dir) {
        const ahead = this.lookAhead(train).signal
        if (ahead && this.interlocking.unusedRouteFrom(ahead)) return
        this.changeEnds(train)
      }
      train.parked = false
      train.destination = def.destination
    }
  }

  /** The signaller decides the road: a train sent elsewhere stops there instead of its booked road. */
  private rebook(train: Train, signal: string) {
    const route = [...this.interlocking.active.keys()].map((id) => this.layout.routes[id])
      .find((d) => d.entry === signal && this.interlocking.active.get(d.id)!.phase !== "IN_USE")
    const booked = train.destination
    if (!route || route.kind !== "arrival" || !booked || !this.layout.roads[booked] || booked === route.destination) return
    this.addLog(`${train.id} was booked to ${this.destinationName(booked)} but is routed to ${this.destinationName(route.destination)}.`, "warn")
    train.destination = route.destination
  }

  // ─── Train movement ───────────────────────────────────────────────────────

  private moveTrain(train: Train) {
    if (train.dwell !== null && train.dwell > 0) {
      train.dwell -= STEP
      if (train.dwell <= 0) this.addLog(`${train.id} ready to leave ${this.berthedRoad(train) ?? "platform"}.`)
      return
    }
    if (train.parked) return

    const ahead = this.lookAhead(train)
    const { brake, accel } = train.cfg

    if (ahead.limit === "station-stop" && ahead.authority <= CREEP && train.speed < 0.6) {
      this.berth(train)
      return
    }

    let target = train.speedLimit / KMH
    for (const s of train.occupiedSegments(this.layout)) {
      target = Math.min(target, this.layout.segments[s].speedLimit / KMH)
    }
    for (const { distance, speed } of ahead.slowdowns) {
      if (distance > ahead.authority) break
      target = Math.min(target, Math.sqrt(speed * speed + 2 * brake * 0.9 * distance))
    }
    // A signal put back in the driver's face: brake, but keep clear of a false dead stop past it.
    const margin = ahead.authority
    target = Math.min(target, margin <= CREEP ? 0 : Math.sqrt(2 * brake * 0.9 * margin))
    if (train.held) target = 0
    if (train.emergency) target = 0

    const wasStanding = train.speed === 0
    if (train.speed < target) train.speed = Math.min(target, train.speed + accel * STEP)
    else train.speed = Math.max(target, train.speed - brake * (train.emergency ? 1.6 : 1) * STEP)
    if (train.speed < 0.01) train.speed = 0
    if (train.speed === 0) return

    if (wasStanding && train.cfg.horn && this.atPlatform(train)) {
      this.hornQueue.push(train.cfg.loco)
      this.addLog(`${train.id} sounded its horn, starting from ${this.destinationName(this.berthedRoad(train)!)}.`)
    }
    train.head += train.speed * STEP
    this.extendTrail(train)
    train.dropCleared(this.layout)
  }

  /** The front follows whatever way the points actually lie. */
  private extendTrail(train: Train) {
    for (;;) {
      const { segment, offset } = train.front(this.layout)
      if (offset <= this.layout.segments[segment].poly.length) return
      const passed = signalAtNode(this.layout, train.frontNode(this.layout), train.dir)
      const next = nextSegment(this.layout, segment, train.dir, (id) => this.interlocking.points[id].position)
      if (!next) {
        train.head -= offset - this.layout.segments[segment].poly.length
        train.speed = 0
        return
      }
      if (passed && passed.kind !== "distant") {
        this.addLog(`${train.id} passed ${passed.id} at ${this.interlocking.aspects[passed.id]}.`,
          this.interlocking.aspects[passed.id] === "RED" ? "warn" : "info")
        this.rebook(train, passed.id)
      }
      train.trail.push(next)
    }
  }

  private berth(train: Train) {
    const road = train.destination!
    train.speed = 0
    train.destination = null
    this.addLog(`${train.id} arrived in ${this.destinationName(road)}.`, "ok")
    if (this.layout.roads[road].kind === "siding") {
      train.parked = true
    } else {
      train.dwell = train.cfg.dwell
    }
  }

  private removeDeparted() {
    for (const t of [...this.trains]) {
      const rear = t.poseAt(this.layout, t.length).x
      const gone = t.dir === "UP" ? rear > WORLD_W + 20 : rear < -20
      if (!gone || (t.dir === "UP" ? !this.sectionsUnder(t).has("TC11") : !this.sectionsUnder(t).has("TC12"))) continue
      this.trains = this.trains.filter((x) => x !== t)
      this.departed++
      this.addLog(`${t.id} left station limits towards the ${t.dir === "UP" ? "east" : "west"}.`, "ok")
    }
  }

  // ─── Automatic route setting ──────────────────────────────────────────────

  /** Requests ordinary routes through the same checks as the operator. */
  private runAutoRouting() {
    for (const train of this.trains) {
      if (train.parked || train.held || (train.dwell !== null && train.dwell > 0)) continue
      if (!train.destination) {
        if (!this.berthedRoad(train)) continue
        train.destination = train.dir === "UP" ? EAST : WEST
      }
      const { signal } = this.lookAhead(train)
      if (!signal || this.interlocking.unusedRouteFrom(signal)) continue
      const choices = this.layout.routes[`${signal}-${train.destination}`]
        ? [train.destination]
        : train.dir === "UP" ? ["PF2", "PF1", "PF3"] : ["PF3", "PF4", "PF2"]
      const id = choices.map((d) => `${signal}-${d}`)
        .find((r) => this.layout.routes[r] && this.interlocking.check(r).ok)
      if (id) this.interlocking.setRoute(id)
    }
  }

  /** Points whose blades lie under a train; used by tests to prove no unsafe movement. */
  pointsUnderTrains(): string[] {
    return this.trains.flatMap((t) => t.occupiedSegments(this.layout).slice(0, -1).flatMap((s) => {
      const at = pointAtNode(this.layout, exitNode(this.layout, s, t.dir))
      return at ? [at.point.id] : []
    }))
  }
}
