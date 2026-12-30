/**
 * Station topology. Only track pieces, blades and signal positions are written by hand;
 * nodes, routes, overlaps and flank protection are all derived from the track graph.
 *
 * World units are roughly metres along the track. y values are schematic.
 */
import type {
  Direction, Layout, PointDef, PointEnd, PointPosition, RoadDef, RouteDef, RoutePoint, SignalDef, SignalKind,
} from "./types"
import { makePolyline, turnoutCurve, type Pt } from "./geometry"

export const WORLD_W = 2780
export const WORLD_H = 1060

export const Y = {
  LS2: 110, LS1: 210,
  PF1: 320, PF2: 430, PF3: 540, PF4: 650,
  GL: 750,
  GS1: 850, GS2: 950,
} as const

const LINE_SPEED = 100
const LOOP_SPEED = 50
const TURNOUT_SPEED = 30
const SIDING_SPEED = 20

export const EAST = "EAST"
export const WEST = "WEST"

const key = (x: number, y: number) => `${x},${y}`

export function buildLayout(): Layout {
  const layout: Layout = {
    width: WORLD_W, height: WORLD_H,
    nodes: {}, segments: {}, sections: {}, points: {}, signals: {}, roads: {}, routes: {},
  }
  const { nodes, segments, sections, points, signals, roads } = layout

  function nodeAt(p: Pt) {
    const id = key(p.x, p.y)
    nodes[id] ??= { id, at: p, left: [], right: [] }
    return nodes[id]
  }

  function addSegment(section: string, pts: Pt[], speedLimit: number): string {
    const id = `${section}/${(sections[section]?.segments.length ?? 0) + 1}`
    const from = nodeAt(pts[0])
    const to = nodeAt(pts[pts.length - 1])
    segments[id] = { id, section, from: from.id, to: to.id, poly: makePolyline(pts), speedLimit }
    from.right.push(id)
    to.left.push(id)
    sections[section] ??= { id: section, segments: [] }
    sections[section].segments.push(id)
    return id
  }

  const straight = (section: string, x0: number, x1: number, y: number, speed = LINE_SPEED) =>
    addSegment(section, [{ x: x0, y }, { x: x1, y }], speed)

  /** Diverging leg between two parallel roads, extended level to a section joint if needed. */
  const curve = (section: string, from: Pt, to: Pt, joint?: { side: "left" | "right"; x: number }) => {
    const pts = turnoutCurve(from, to)
    if (joint?.side === "right") pts.push({ x: joint.x, y: to.y })
    if (joint?.side === "left") pts.unshift({ x: joint.x, y: from.y })
    return addSegment(section, pts, TURNOUT_SPEED)
  }

  function pointEnd(at: Pt, legs: "left" | "right", normal: string, reverse: string): PointEnd {
    const node = nodeAt(at)
    const toe = (legs === "right" ? node.left : node.right)[0]
    return { node: node.id, section: segments[normal].section, toe, normal, reverse, legs }
  }

  function addPoint(id: string, description: string, ends: PointEnd[]) {
    points[id] = { id, description, ends } satisfies PointDef
  }

  /** Crossover from the lower-x end to the higher-x end, split by an insulated joint in the middle. */
  function crossover(id: string, description: string, left: Pt, leftSec: string, right: Pt, rightSec: string,
                     bounds: { leftX0: number; leftX1: number; rightX0: number; rightX1: number }) {
    const pts = turnoutCurve(left, right)
    const mid = pts.length >> 1
    straight(leftSec, bounds.leftX0, left.x, left.y)
    const leftNormal = straight(leftSec, left.x, bounds.leftX1, left.y)
    const leftLeg = addSegment(leftSec, pts.slice(0, mid + 1), TURNOUT_SPEED)
    const rightNormal = straight(rightSec, bounds.rightX0, right.x, right.y)
    straight(rightSec, right.x, bounds.rightX1, right.y)
    const rightLeg = addSegment(rightSec, pts.slice(mid), TURNOUT_SPEED)
    addPoint(id, description, [
      pointEnd(left, "right", leftNormal, leftLeg),
      pointEnd(right, "left", rightNormal, rightLeg),
    ])
  }

  // ── UP line, left to right ────────────────────────────────────────────────
  straight("TC01", -520, 130, Y.PF2)
  straight("TC02", 130, 330, Y.PF2)
  crossover("P1", "West crossover, down to up", { x: 410, y: Y.PF3 }, "TC14", { x: 520, y: Y.PF2 }, "TC03",
    { leftX0: 330, leftX1: 545, rightX0: 330, rightX1: 545 })
  crossover("P2", "West crossover, up to down", { x: 570, y: Y.PF2 }, "TC04", { x: 680, y: Y.PF3 }, "TC15",
    { leftX0: 545, leftX1: 705, rightX0: 545, rightX1: 705 })

  straight("TC05", 705, 730, Y.PF2)
  const p3n = straight("TC05", 730, 1010, Y.PF2)
  const p3r = curve("TC05", { x: 730, y: Y.PF2 }, { x: 840, y: Y.PF1 }, { side: "right", x: 855 })
  addPoint("P3", "Up main to up loop, west end", [pointEnd({ x: 730, y: Y.PF2 }, "right", p3n, p3r)])
  straight("TC06", 1010, 1600, Y.PF2)

  const p11n = straight("TC07", 1600, 2040, Y.PF2)
  const p11r = addSegment("TC07", [{ x: 1600, y: Y.PF1 }, ...turnoutCurve({ x: 1930, y: Y.PF1 }, { x: 2040, y: Y.PF2 })], TURNOUT_SPEED)
  straight("TC07", 2040, 2065, Y.PF2)
  addPoint("P11", "Up loop to up main, east end", [pointEnd({ x: 2040, y: Y.PF2 }, "left", p11n, p11r)])

  // ── DOWN line, left to right ──────────────────────────────────────────────
  straight("TC12", -520, 130, Y.PF3)
  straight("TC13", 130, 330, Y.PF3)
  straight("TC16", 705, 730, Y.PF3)
  const p4n = straight("TC16", 730, 1010, Y.PF3)
  const p4r = curve("TC16", { x: 730, y: Y.PF3 }, { x: 840, y: Y.PF4 }, { side: "right", x: 855 })
  addPoint("P4", "Down main to down loop, west end", [pointEnd({ x: 730, y: Y.PF3 }, "right", p4n, p4r)])
  straight("TC17", 1010, 1600, Y.PF3)

  const p12n = straight("TC18", 1600, 2040, Y.PF3)
  const p12r = curve("TC18", { x: 1930, y: Y.PF4 }, { x: 2040, y: Y.PF3 }, { side: "left", x: 1915 })
  straight("TC18", 2040, 2065, Y.PF3)
  addPoint("P12", "Down main to down loop, east end", [pointEnd({ x: 2040, y: Y.PF3 }, "left", p12n, p12r)])

  crossover("P13", "East crossover, down to up", { x: 2090, y: Y.PF3 }, "TC19", { x: 2200, y: Y.PF2 }, "TC08",
    { leftX0: 2065, leftX1: 2225, rightX0: 2065, rightX1: 2225 })
  crossover("P14", "East crossover, up to down", { x: 2250, y: Y.PF2 }, "TC09", { x: 2360, y: Y.PF3 }, "TC20",
    { leftX0: 2225, leftX1: 2460, rightX0: 2225, rightX1: 2460 })
  straight("TC10", 2460, 2650, Y.PF2)
  straight("TC11", 2650, 3300, Y.PF2)
  straight("TC21", 2460, 2650, Y.PF3)
  straight("TC22", 2650, 3300, Y.PF3)

  // ── Up loop and loco sidings ──────────────────────────────────────────────
  straight("TC23", 855, 875, Y.PF1, LOOP_SPEED)
  const p5n = straight("TC23", 875, 1010, Y.PF1, LOOP_SPEED)
  const p5r = curve("TC23", { x: 875, y: Y.PF1 }, { x: 985, y: Y.LS1 }, { side: "right", x: 1010 })
  addPoint("P5", "Up loop to loco sidings", [pointEnd({ x: 875, y: Y.PF1 }, "right", p5n, p5r)])
  straight("TC24", 1010, 1600, Y.PF1, LOOP_SPEED)

  straight("TC30", 1010, 1035, Y.LS1, SIDING_SPEED)
  const p7n = straight("TC30", 1035, 1190, Y.LS1, SIDING_SPEED)
  const p7r = curve("TC30", { x: 1035, y: Y.LS1 }, { x: 1135, y: Y.LS2 }, { side: "right", x: 1190 })
  addPoint("P7", "Loco siding 1 / 2", [pointEnd({ x: 1035, y: Y.LS1 }, "right", p7n, p7r)])
  straight("TC31", 1190, 1600, Y.LS1, SIDING_SPEED)
  straight("TC32", 1190, 1600, Y.LS2, SIDING_SPEED)

  // ── Down loop, goods loop and goods sidings ───────────────────────────────
  straight("TC25", 855, 875, Y.PF4, LOOP_SPEED)
  const p6n = straight("TC25", 875, 1010, Y.PF4, LOOP_SPEED)
  const p6r = curve("TC25", { x: 875, y: Y.PF4 }, { x: 975, y: Y.GL }, { side: "right", x: 1010 })
  addPoint("P6", "Down loop to goods loop, west end", [pointEnd({ x: 875, y: Y.PF4 }, "right", p6n, p6r)])
  straight("TC26", 1010, 1600, Y.PF4, LOOP_SPEED)

  const p10n = straight("TC27", 1600, 1890, Y.PF4, LOOP_SPEED)
  const p10r = curve("TC27", { x: 1790, y: Y.GL }, { x: 1890, y: Y.PF4 }, { side: "left", x: 1775 })
  straight("TC27", 1890, 1915, Y.PF4, LOOP_SPEED)
  addPoint("P10", "Down loop to goods loop, east end", [pointEnd({ x: 1890, y: Y.PF4 }, "left", p10n, p10r)])

  straight("TC28", 1010, 1600, Y.GL, LOOP_SPEED)
  const p8n = straight("TC29", 1600, 1750, Y.GL, LOOP_SPEED)
  const p8r = curve("TC29", { x: 1650, y: Y.GS1 }, { x: 1750, y: Y.GL }, { side: "left", x: 1635 })
  straight("TC29", 1750, 1775, Y.GL, LOOP_SPEED)
  addPoint("P8", "Goods loop to goods sidings", [pointEnd({ x: 1750, y: Y.GL }, "left", p8n, p8r)])

  const p9n = straight("TC33", 1420, 1580, Y.GS1, SIDING_SPEED)
  const p9r = curve("TC33", { x: 1480, y: Y.GS2 }, { x: 1580, y: Y.GS1 }, { side: "left", x: 1420 })
  straight("TC33", 1580, 1635, Y.GS1, SIDING_SPEED)
  addPoint("P9", "Goods siding 1 / 2", [pointEnd({ x: 1580, y: Y.GS1 }, "left", p9n, p9r)])
  straight("TC34", 1010, 1420, Y.GS1, SIDING_SPEED)
  straight("TC35", 1010, 1420, Y.GS2, SIDING_SPEED)

  // ── Roads ─────────────────────────────────────────────────────────────────
  const road = (id: string, name: string, section: string, kind: RoadDef["kind"], platform: number | null = null) => {
    roads[id] = { id, name, section, kind, platform }
  }
  road("PF1", "Up Loop", "TC24", "loop", 1)
  road("PF2", "Up Main", "TC06", "main", 2)
  road("PF3", "Down Main", "TC17", "main", 3)
  road("PF4", "Down Loop", "TC26", "loop", 4)
  road("GL", "Goods Loop", "TC28", "goods")
  road("LS1", "Loco Siding 1", "TC31", "siding")
  road("LS2", "Loco Siding 2", "TC32", "siding")
  road("GS1", "Goods Siding 1", "TC34", "siding")
  road("GS2", "Goods Siding 2", "TC35", "siding")

  // ── Signals: odd numbers read UP, even numbers read DOWN ──────────────────
  const signal = (id: string, name: string, x: number, y: number, dir: Direction, kind: SignalKind, approach: string[]) => {
    const node = nodes[key(x, y)]
    if (!node) throw new Error(`Signal ${id} is not at a section joint`)
    signals[id] = { id, name, node: node.id, at: node.at, dir, kind, approach } satisfies SignalDef
  }
  signal("D1", "Up Distant", 130, Y.PF2, "UP", "distant", ["TC01"])
  signal("S1", "Up Home", 330, Y.PF2, "UP", "home", ["TC02", "TC01"])
  signal("S3", "PF1 Up Starter", 1600, Y.PF1, "UP", "starter", ["TC24"])
  signal("S5", "PF2 Up Starter", 1600, Y.PF2, "UP", "starter", ["TC06"])
  signal("S7", "PF3 Up Starter", 1600, Y.PF3, "UP", "starter", ["TC17"])
  signal("S9", "PF4 Up Starter", 1600, Y.PF4, "UP", "starter", ["TC26"])
  signal("S11", "Goods Loop Up Starter", 1600, Y.GL, "UP", "starter", ["TC28"])
  signal("S13", "Goods Siding 1 Exit", 1420, Y.GS1, "UP", "shunt", ["TC34"])
  signal("S15", "Goods Siding 2 Exit", 1420, Y.GS2, "UP", "shunt", ["TC35"])
  signal("S17", "Up Advanced Starter", 2460, Y.PF2, "UP", "advanced", ["TC09"])

  signal("D2", "Down Distant", 2650, Y.PF3, "DOWN", "distant", ["TC22"])
  signal("S2", "Down Home", 2460, Y.PF3, "DOWN", "home", ["TC21", "TC22"])
  signal("S4", "PF1 Down Starter", 1010, Y.PF1, "DOWN", "starter", ["TC24"])
  signal("S6", "PF2 Down Starter", 1010, Y.PF2, "DOWN", "starter", ["TC06"])
  signal("S8", "PF3 Down Starter", 1010, Y.PF3, "DOWN", "starter", ["TC17"])
  signal("S10", "PF4 Down Starter", 1010, Y.PF4, "DOWN", "starter", ["TC26"])
  signal("S12", "Goods Loop Down Starter", 1010, Y.GL, "DOWN", "starter", ["TC28"])
  signal("S14", "Loco Siding 1 Exit", 1190, Y.LS1, "DOWN", "shunt", ["TC31"])
  signal("S16", "Loco Siding 2 Exit", 1190, Y.LS2, "DOWN", "shunt", ["TC32"])
  signal("S18", "Down Advanced Starter", 330, Y.PF3, "DOWN", "advanced", ["TC14"])

  deriveRoutes(layout)
  return layout
}

// ─── Graph queries ──────────────────────────────────────────────────────────

interface NodeIndex { points: Map<string, { point: PointDef; end: PointEnd }>; signals: Map<string, SignalDef> }
const indexes = new WeakMap<Layout, NodeIndex>()

/** What stands at each node. Built once, after the hand-written layout is complete. */
function indexOf(layout: Layout): NodeIndex {
  let index = indexes.get(layout)
  if (!index) {
    index = {
      points: new Map(Object.values(layout.points).flatMap((point) => point.ends.map((end) => [end.node, { point, end }] as const))),
      signals: new Map(Object.values(layout.signals).map((s) => [s.node + s.dir, s])),
    }
    indexes.set(layout, index)
  }
  return index
}

export const pointAtNode = (layout: Layout, node: string) => indexOf(layout).points.get(node) ?? null

export const signalAtNode = (layout: Layout, node: string, dir: Direction) =>
  indexOf(layout).signals.get(node + dir) ?? null

export const exitNode = (layout: Layout, seg: string, dir: Direction) =>
  dir === "UP" ? layout.segments[seg].to : layout.segments[seg].from

/** Segment reached when leaving `seg` in direction `dir`, given how the points lie. Null at a buffer stop or boundary. */
export function nextSegment(
  layout: Layout, seg: string, dir: Direction, lie: (pointId: string) => PointPosition,
): string | null {
  const node = layout.nodes[exitNode(layout, seg, dir)]
  const at = pointAtNode(layout, node.id)
  if (at) {
    if (seg !== at.end.toe) return at.end.toe
    return lie(at.point.id) === "NORMAL" ? at.end.normal : at.end.reverse
  }
  return (dir === "UP" ? node.right : node.left)[0] ?? null
}

// ─── Route derivation ───────────────────────────────────────────────────────

interface Trace { segments: string[]; points: RoutePoint[]; exit: SignalDef | null }

function deriveRoutes(layout: Layout) {
  const roadOf = (section: string) => Object.values(layout.roads).find((r) => r.section === section) ?? null

  for (const entry of Object.values(layout.signals)) {
    if (entry.kind === "distant" || entry.kind === "advanced") continue
    const node = layout.nodes[entry.node]
    const first = (entry.dir === "UP" ? node.right : node.left)[0]
    const traces: Trace[] = []
    trace(layout, first, entry.dir, { segments: [], points: [], exit: null }, traces)

    for (const t of traces) {
      const sections = [...new Set(t.segments.map((s) => layout.segments[s].section))]
      const lastSection = sections[sections.length - 1]
      const road = roadOf(lastSection)
      if (!t.exit && !road) continue // ran out onto the wrong line

      const departure = t.exit?.kind === "advanced"
      const destination = departure ? (entry.dir === "UP" ? EAST : WEST) : road!.id
      const id = `${entry.id}-${destination}`
      const reversed = t.points.filter((p) => p.position === "REVERSE").length
      const existing = layout.routes[id]
      if (existing && existing.points.filter((p) => p.position === "REVERSE").length <= reversed) continue

      layout.routes[id] = {
        id, entry: entry.id, exit: t.exit?.id ?? null, destination,
        label: `${entry.id} → ${departure ? `${t.exit!.id} (${destination === EAST ? "East" : "West"})` : destination}`,
        kind: departure ? "departure" : "arrival",
        dir: entry.dir, segments: t.segments, sections, points: t.points,
        overlap: t.exit && !departure ? overlapBeyond(layout, t.exit) : null,
        flankSignals: flankSignals(layout, t),
        diverging: reversed > 0,
      }
    }
  }
}

function addPointUse(list: RoutePoint[], id: string, position: PointPosition, section: string): RoutePoint[] | null {
  const seen = list.find((p) => p.id === id)
  if (!seen) return [...list, { id, position, sections: [section] }]
  if (seen.position !== position) return null
  return list.map((p) => (p === seen ? { ...p, sections: [...new Set([...p.sections, section])] } : p))
}

function trace(layout: Layout, seg: string, dir: Direction, so: Trace, out: Trace[]) {
  const segs = [...so.segments, seg]
  const nodeId = exitNode(layout, seg, dir)
  const signal = signalAtNode(layout, nodeId, dir)
  if (signal && signal.kind !== "distant") {
    out.push({ segments: segs, points: so.points, exit: signal })
    return
  }
  const at = pointAtNode(layout, nodeId)
  if (!at) {
    const node = layout.nodes[nodeId]
    const next = (dir === "UP" ? node.right : node.left)[0]
    if (next) trace(layout, next, dir, { ...so, segments: segs }, out)
    else out.push({ segments: segs, points: so.points, exit: null })
    return
  }
  const { point, end } = at
  const options: [string, PointPosition][] = seg === end.toe
    ? [[end.normal, "NORMAL"], [end.reverse, "REVERSE"]]
    : [[end.toe, seg === end.normal ? "NORMAL" : "REVERSE"]]
  for (const [next, position] of options) {
    const used = addPointUse(so.points, point.id, position, end.section)
    if (used) trace(layout, next, dir, { ...so, segments: segs, points: used }, out)
  }
}

function overlapBeyond(layout: Layout, exit: SignalDef): RouteDef["overlap"] {
  const node = layout.nodes[exit.node]
  let seg: string | null = (exit.dir === "UP" ? node.right : node.left)[0] ?? null
  if (!seg) return null
  const section = layout.segments[seg].section
  let pts: RoutePoint[] = []
  while (seg && layout.segments[seg].section === section) {
    const at = pointAtNode(layout, exitNode(layout, seg, exit.dir))
    if (at && seg !== at.end.toe) {
      pts = addPointUse(pts, at.point.id, seg === at.end.normal ? "NORMAL" : "REVERSE", section) ?? pts
    }
    seg = nextSegment(layout, seg, exit.dir, () => "NORMAL")
  }
  return { section, points: pts }
}

/** Follow the unused leg of every point in the route until a signal protects it. */
function flankSignals(layout: Layout, t: Trace): string[] {
  const found = new Set<string>()
  const walk = (seg: string, dir: Direction) => {
    const nodeId = exitNode(layout, seg, dir)
    const facing = signalAtNode(layout, nodeId, dir === "UP" ? "DOWN" : "UP")
    if (facing) {
      if (facing.kind !== "distant") found.add(facing.id)
      return
    }
    const at = pointAtNode(layout, nodeId)
    if (!at) {
      const node = layout.nodes[nodeId]
      const next = (dir === "UP" ? node.right : node.left)[0]
      if (next) walk(next, dir)
      return
    }
    // Reaching the far end of a crossover: the same point machine holds it away from us.
    if (seg !== at.end.toe) return
    walk(at.end.normal, dir)
    walk(at.end.reverse, dir)
  }
  for (const use of t.points) {
    for (const end of layout.points[use.id].ends) {
      if (!t.segments.includes(end.toe)) continue
      const unused = use.position === "NORMAL" ? end.reverse : end.normal
      const dir: Direction = end.legs === "right" ? "UP" : "DOWN"
      const far = pointAtNode(layout, exitNode(layout, unused, dir))
      if (far && far.point.id === use.id) continue
      walk(unused, dir)
    }
  }
  return [...found]
}
