/** Draws the engine's state. Holds only the camera; every colour on screen is read from the engine each frame. */
import type { Engine } from "../sim/engine"
import type { Train } from "../sim/train"
import type { RouteCheck } from "../sim/interlocking"
import type { PointEnd, RouteDef, SignalAspect } from "../sim/types"
import { WORLD_W, WORLD_H, EAST, WEST, Y } from "../sim/layout"
import { dist, distToPoly, sampleAt, type Polyline, type Pt } from "../sim/geometry"

export interface Pick { kind: "signal" | "point" | "train" | "road"; id: string }

export interface DiagramView {
  entry: string | null
  route: RouteDef | null
  check: RouteCheck | null
  /** Destination → can it be set right now. Only while an entry signal is chosen. */
  options: Map<string, boolean>
  point: string | null
  train: string | null
  /** Sections and points named in the latest refusal, flashed briefly. */
  blamed: { sections: string[]; points: string[] } | null
}

export const COLOR = {
  bg: "#0b0f12",
  track: "#6b7780",
  route: "#f2c94c",
  occupied: "#f04438",
  preview: "#53b1fd",
  blocked: "#fd853a",
  platform: "#1d262c",
  text: "#dfe6ea",
  dim: "#8b99a3",
  red: "#ff3b30",
  yellow: "#ffcc00",
  green: "#2bd96b",
  lampOff: "#263038",
} as const

const FONT = "ui-monospace, 'Cascadia Mono', Consolas, monospace"
const GAP_LENGTH = 44

export class CanvasRenderer {
  zoom = 1
  private ctx: CanvasRenderingContext2D
  private panX = 0
  private panY = 0
  private base = 1
  private originX = 0
  private originY = 0
  private w = 0
  private h = 0
  private dpr = 1
  private clock = 0
  private hover: Pick | null = null
  private pointers = new Map<string, Pt>()
  private moved = 0
  private abort = new AbortController()
  private observer: ResizeObserver
  private reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")

  constructor(private canvas: HTMLCanvasElement, private engine: Engine, private onPick: (p: Pick | null) => void) {
    this.ctx = canvas.getContext("2d")!
    this.attachInput()
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(canvas)
    this.resize()
  }

  dispose() {
    this.abort.abort()
    this.observer.disconnect()
  }

  // ─── Camera ───────────────────────────────────────────────────────────────

  private resize() {
    const { width, height } = this.canvas.getBoundingClientRect()
    if (!width || !height) return
    this.w = width
    this.h = height
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.canvas.width = Math.round(width * this.dpr)
    this.canvas.height = Math.round(height * this.dpr)
    this.base = Math.min((width - 24) / WORLD_W, (height - 24) / WORLD_H)
    // On a narrow screen, fill the height and let the operator pan sideways.
    if (width < 640) this.base = Math.max(this.base, (height - 24) / WORLD_H)
    this.originX = width < 640 ? 12 : (width - WORLD_W * this.base) / 2
    this.originY = (height - WORLD_H * this.base) / 2
  }

  fitView() {
    this.zoom = 1
    this.panX = 0
    this.panY = 0
  }

  zoomBy(factor: number, at: Pt = { x: this.w / 2, y: this.h / 2 }) {
    const next = Math.max(0.6, Math.min(6, this.zoom * factor))
    const world = this.toWorld(at)
    this.zoom = next
    this.panX += at.x - this.x(world.x)
    this.panY += at.y - this.y(world.y)
    this.keepInView()
  }

  /** Never let the station be dragged out of sight. */
  private keepInView() {
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
    this.panX = clamp(this.panX, this.w * 0.4 - this.originX - WORLD_W * this.k, this.w * 0.6 - this.originX)
    this.panY = clamp(this.panY, this.h * 0.4 - this.originY - WORLD_H * this.k, this.h * 0.6 - this.originY)
  }

  private get k() { return this.base * this.zoom }
  private x = (wx: number) => this.originX + this.panX + wx * this.k
  private y = (wy: number) => this.originY + this.panY + wy * this.k
  private toWorld = (p: Pt): Pt => ({
    x: (p.x - this.originX - this.panX) / this.k, y: (p.y - this.originY - this.panY) / this.k,
  })

  private attachInput() {
    const { canvas } = this
    const signal = this.abort.signal
    const local = (e: MouseEvent): Pt => {
      const r = canvas.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault()
      this.zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, local(e))
    }, { passive: false, signal })

    canvas.addEventListener("pointerdown", (e) => {
      if (this.pointers.size === 0) this.moved = 0
      this.pointers.set(String(e.pointerId), local(e))
      canvas.setPointerCapture(e.pointerId)
    }, { signal })

    canvas.addEventListener("pointermove", (e) => {
      const p = local(e)
      const id = String(e.pointerId)
      const before = this.pointers.get(id)
      if (!before) {
        this.hover = this.pick(p)
        canvas.style.cursor = this.hover ? "pointer" : "grab"
        return
      }
      const other = [...this.pointers].find(([k]) => k !== id)?.[1]
      this.moved += dist(before, p)
      this.pointers.set(id, p)
      if (other) {
        const middle = { x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 }
        this.zoomBy(dist(p, other) / Math.max(1, dist(before, other)), middle)
      }
      if (this.moved > 5) {
        const share = other ? 0.5 : 1
        this.panX += (p.x - before.x) * share
        this.panY += (p.y - before.y) * share
        this.keepInView()
        canvas.style.cursor = "grabbing"
      }
    }, { signal })

    const end = (e: PointerEvent, click: boolean) => {
      const wasDown = this.pointers.delete(String(e.pointerId))
      if (click && wasDown && this.moved <= 5) this.onPick(this.pick(local(e)))
      canvas.style.cursor = "grab"
    }
    canvas.addEventListener("pointerup", (e) => end(e, true), { signal })
    canvas.addEventListener("pointercancel", (e) => end(e, false), { signal })
    canvas.addEventListener("lostpointercapture", (e) => { this.pointers.delete(String(e.pointerId)) }, { signal })
    canvas.addEventListener("pointerleave", () => { this.hover = null }, { signal })
  }

  private pick(p: Pt): Pick | null {
    const { layout, trains } = this.engine
    const near = <T>(items: T[], at: (t: T) => Pt, reach: number): T | null => {
      let best: T | null = null
      let bestD = reach
      for (const it of items) {
        const d = dist(at(it), p)
        if (d < bestD) { best = it; bestD = d }
      }
      return best
    }
    const sig = near(Object.values(layout.signals).filter((s) => s.kind !== "distant"), (s) => this.signalBox(s.id).center, 24)
    if (sig) return { kind: "signal", id: sig.id }
    const ends = Object.values(layout.points).flatMap((pt) => pt.ends.map((end) => ({ id: pt.id, end })))
    const pt = near(ends, ({ end }) => this.pointLabelAt(end), 18) ??
      near(ends, ({ end }) => { const a = layout.nodes[end.node].at; return { x: this.x(a.x), y: this.y(a.y) } }, 13)
    if (pt) return { kind: "point", id: pt.id }
    for (const r of Object.values(layout.roads)) {
      const at = this.roadLabelAt(r.id)
      const dx = at.align === "left" ? p.x - at.x : at.x - p.x
      if (dx > -4 && dx < 130 && Math.abs(p.y - at.y) < 9) return { kind: "road", id: r.id }
    }
    const w = this.toWorld(p)
    for (const t of trains) {
      if (t.vehicles(layout).some((v) => Math.abs(v.x - w.x) < 16 && Math.abs(v.y - w.y) * this.k < 9)) return { kind: "train", id: t.id }
      const tag = this.trainTagAt(t)
      if (Math.abs(tag.x - p.x) < 36 && Math.abs(tag.y - p.y) < 10) return { kind: "train", id: t.id }
    }
    for (const r of Object.values(layout.roads)) {
      if (layout.sections[r.section].segments.some((s) => distToPoly(w, layout.segments[s].poly.pts) * this.k < 16)) {
        return { kind: "road", id: r.id }
      }
    }
    return null
  }

  // ─── Frame ────────────────────────────────────────────────────────────────

  render(view: DiagramView, dt: number) {
    this.clock += dt
    const { ctx } = this
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.fillStyle = COLOR.bg
    ctx.fillRect(0, 0, this.w, this.h)
    ctx.lineJoin = "round"
    this.drawPlatforms()
    this.drawTracks(view)
    this.drawJoints()
    this.drawBufferStops()
    this.drawTrains(view)
    this.drawSectionLabels(view)
    this.drawRoadLabels(view)
    this.drawPoints(view)
    this.drawSignals(view)
    this.drawLineLabels(view)
  }

  private get blink() {
    return this.reducedMotion.matches || Math.floor(this.clock * 2.5) % 2 === 0
  }

  private get lineW() { return Math.max(3, 8 * this.k) }

  private stroke(pts: Pt[], width: number, color: string, dash: number[] = []) {
    const { ctx } = this
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.lineCap = "butt"
    ctx.setLineDash(dash)
    ctx.beginPath()
    pts.forEach((p, i) => (i ? ctx.lineTo(this.x(p.x), this.y(p.y)) : ctx.moveTo(this.x(p.x), this.y(p.y))))
    ctx.stroke()
    ctx.setLineDash([])
  }

  private text(str: string, x: number, y: number, color: string, size = 11, align: CanvasTextAlign = "left", weight = 500) {
    const { ctx } = this
    ctx.font = `${weight} ${size}px ${FONT}`
    ctx.textAlign = align
    ctx.textBaseline = "middle"
    ctx.fillStyle = color
    ctx.fillText(str, x, y)
  }

  // ─── Track ────────────────────────────────────────────────────────────────

  /** Part of a segment to draw: a gap shows the leg the blades are not set for. */
  private visiblePart(id: string): Pt[] {
    const { layout, interlocking } = this.engine
    const { poly } = layout.segments[id]
    let from = 0
    let to = poly.length
    for (const [pid, def] of Object.entries(layout.points)) {
      const state = interlocking.points[pid]
      for (const end of def.ends) {
        if (id !== end.normal && id !== end.reverse) continue
        const setLeg = state.moving ? null : state.position === "NORMAL" ? end.normal : end.reverse
        if (id === setLeg) continue
        if (end.legs === "right") from = GAP_LENGTH
        else to = poly.length - GAP_LENGTH
      }
    }
    return from > 0 || to < poly.length ? slice(poly, from, Math.max(from, to)) : poly.pts
  }

  private drawTracks(view: DiagramView) {
    const { layout, interlocking, trains } = this.engine
    const parts = new Map(Object.keys(layout.segments).map((id) => [id, this.visiblePart(id)]))
    for (const pts of parts.values()) this.stroke(pts, this.lineW, COLOR.track)

    for (const ar of interlocking.active.values()) {
      const def = layout.routes[ar.id]
      const dash = ar.phase === "SETTING" || ar.phase === "TIMED_RELEASE" ? [8, 5] : []
      if (ar.overlapHeld && def.overlap) {
        for (const id of this.setSegments(def.overlap.section)) this.stroke(parts.get(id)!, this.lineW * 0.55, COLOR.route, [3, 4])
      }
      for (const id of def.segments) {
        if (!ar.released.has(layout.segments[id].section)) this.stroke(parts.get(id)!, this.lineW, COLOR.route, dash)
      }
    }

    const under = new Set(trains.flatMap((t) => t.occupiedSegments(layout)))
    for (const s of interlocking.occupied) {
      const set = this.setSegments(s)
      for (const id of layout.sections[s].segments) {
        if (set.includes(id) || under.has(id)) this.stroke(parts.get(id)!, this.lineW, COLOR.occupied)
      }
    }

    if (view.route) {
      const color = view.check?.ok ? COLOR.preview : COLOR.blocked
      for (const id of view.route.segments) this.stroke(layout.segments[id].poly.pts, this.lineW + 5, color + "55")
      for (const id of view.route.segments) this.stroke(layout.segments[id].poly.pts, Math.max(1.5, this.lineW * 0.4), color, [9, 6])
    }
    if (view.blamed && this.blink) {
      for (const s of view.blamed.sections) {
        for (const id of layout.sections[s].segments) this.stroke(parts.get(id)!, this.lineW + 6, COLOR.blocked + "88")
      }
    }
  }

  /** Segments of a section that are connected through its points as they lie. */
  private setSegments(section: string): string[] {
    const { layout, interlocking } = this.engine
    const unset = new Set<string>()
    for (const [id, def] of Object.entries(layout.points)) {
      for (const end of def.ends) {
        if (end.section === section) unset.add(interlocking.points[id].position === "NORMAL" ? end.reverse : end.normal)
      }
    }
    return layout.sections[section].segments.filter((s) => !unset.has(s))
  }

  private drawJoints() {
    const { layout } = this.engine
    const { ctx } = this
    ctx.strokeStyle = COLOR.text
    ctx.lineWidth = 1.5
    const half = this.lineW / 2 + 3
    for (const node of Object.values(layout.nodes)) {
      const left = node.left[0]
      const right = node.right[0]
      if (!left || !right || layout.segments[left].section === layout.segments[right].section) continue
      const { angle } = sampleAt(layout.segments[left].poly, Infinity)
      const nx = -Math.sin(angle) * half
      const ny = Math.cos(angle) * half
      ctx.beginPath()
      ctx.moveTo(this.x(node.at.x) - nx, this.y(node.at.y) - ny)
      ctx.lineTo(this.x(node.at.x) + nx, this.y(node.at.y) + ny)
      ctx.stroke()
    }
  }

  private drawBufferStops() {
    const { layout } = this.engine
    const { ctx } = this
    for (const node of Object.values(layout.nodes)) {
      if (node.left.length && node.right.length) continue
      if (node.at.x < 0 || node.at.x > WORLD_W) continue
      const x = this.x(node.at.x)
      const y = this.y(node.at.y)
      const back = node.left.length ? -5 : 5
      ctx.strokeStyle = COLOR.text
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.moveTo(x + back, y - 8)
      ctx.lineTo(x, y - 8)
      ctx.lineTo(x, y + 8)
      ctx.lineTo(x + back, y + 8)
      ctx.stroke()
    }
  }

  private drawPlatforms() {
    const { ctx } = this
    for (const [y, label] of [[(Y.PF1 + Y.PF2) / 2, "PLATFORMS 1 / 2"], [(Y.PF3 + Y.PF4) / 2, "PLATFORMS 3 / 4"]] as const) {
      const x0 = this.x(1050)
      const x1 = this.x(1560)
      const h = 26 * this.k
      ctx.fillStyle = COLOR.platform
      ctx.fillRect(x0, this.y(y) - h / 2, x1 - x0, h)
      if (h >= 9) this.text(label, (x0 + x1) / 2, this.y(y), COLOR.dim, Math.min(12, h * 0.85), "center")
    }
  }

  // ─── Labels ───────────────────────────────────────────────────────────────

  private drawSectionLabels(view: DiagramView) {
    if (this.k < 0.33) return
    const { interlocking } = this.engine
    for (const [id, at] of this.sectionSpots()) {
      const blamed = view.blamed?.sections.includes(id)
      const color = blamed ? COLOR.blocked : interlocking.occupied.has(id) ? COLOR.occupied : interlocking.sectionRoute(id) ? COLOR.route : COLOR.dim
      this.text(id, this.x(at.x), this.y(at.y) + at.dy, color, 10, "center", 400)
    }
  }

  private spots: { k: number; at: Map<string, Pt & { dy: number }> } | null = null

  /** Room for each section name, clear of tracks, signals, point labels and road names. Depends only on scale. */
  private sectionSpots() {
    if (this.spots?.k === this.k) return this.spots.at
    const { layout } = this.engine
    const boxes: [number, number, number, number][] = [(Y.PF1 + Y.PF2) / 2, (Y.PF3 + Y.PF4) / 2]
      .map((y) => [this.x(1050), this.y(y - 13), this.x(1560), this.y(y + 13)])
    for (const id of Object.keys(layout.signals)) {
      const { post, y, r, f } = this.signalBox(id)
      boxes.push([post.x - (f > 0 ? 28 : 6 * r + 14), y - r - 3, post.x + (f > 0 ? 6 * r + 14 : 28), y + r + 3])
    }
    for (const p of Object.values(layout.points)) for (const e of p.ends) {
      const c = this.pointLabelAt(e)
      boxes.push([c.x - 17, c.y - 8, c.x + 17, c.y + 8])
    }
    for (const r of Object.values(layout.roads)) {
      const at = this.roadLabelAt(r.id)
      boxes.push(at.align === "left" ? [at.x, at.y - 8, at.x + 125, at.y + 8] : [at.x - 125, at.y - 8, at.x, at.y + 8])
    }
    for (const seg of Object.values(layout.segments)) {
      for (let d = 0; d <= seg.poly.length; d += 8) {
        const p = sampleAt(seg.poly, d)
        const half = this.lineW / 2 + 1
        boxes.push([this.x(p.x) - half, this.y(p.y) - half, this.x(p.x) + half, this.y(p.y) + half])
      }
    }
    const at = new Map<string, Pt & { dy: number }>()
    for (const sec of Object.values(layout.sections)) {
      const runs = sec.segments.flatMap((id) => {
        const { pts } = layout.segments[id].poly
        return pts.slice(1).flatMap((p, i) => (p.y === pts[i].y ? [[Math.max(0, pts[i].x), Math.min(WORLD_W, p.x), p.y]] : []))
      }).sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]))
      search: for (const [x0, x1, y] of runs) for (const share of [0.5, 0.35, 0.65, 0.2, 0.8]) for (const side of [1, -1]) {
        const x = x0 + (x1 - x0) * share
        const dy = side * (this.lineW / 2 + 11)
        const [cx, cy] = [this.x(x), this.y(y) + dy]
        const clash = boxes.some(([l, t, r, b]) => cx + 14 > l && cx - 14 < r && cy + 5 > t && cy - 5 < b)
        if (clash) continue
        at.set(sec.id, { x, y, dy })
        boxes.push([cx - 14, cy - 6, cx + 14, cy + 6])
        break search
      }
    }
    this.spots = { k: this.k, at }
    return at
  }

  /** Siding names sit beyond the buffer stop, clear of the wagons. */
  private roadLabelAt(id: string): Pt & { align: "left" | "right" } {
    const { layout } = this.engine
    const road = layout.roads[id]
    const seg = layout.segments[layout.sections[road.section].segments[0]]
    const [from, to] = [layout.nodes[seg.from], layout.nodes[seg.to]]
    if (road.kind !== "siding") return { x: this.x(from.at.x) + 7, y: this.y(from.at.y) - this.lineW / 2 - 9, align: "left" }
    return to.right.length === 0
      ? { x: this.x(to.at.x) + 10, y: this.y(to.at.y), align: "left" }
      : { x: this.x(from.at.x) - 10, y: this.y(from.at.y), align: "right" }
  }

  private drawRoadLabels(view: DiagramView) {
    const { layout, interlocking } = this.engine
    for (const r of Object.values(layout.roads)) {
      const option = view.options.get(r.id)
      const blocked = interlocking.blockedRoads.has(r.id)
      const label = `${this.k < 0.33 ? r.id : `${r.id} ${r.name}`}${blocked ? " (blocked)" : ""}`
      const at = this.roadLabelAt(r.id)
      if (option !== undefined) this.chip(label, at, option, at.align)
      else this.text(label, at.x, at.y, blocked ? COLOR.blocked : COLOR.text, 11, at.align, 600)
    }
  }

  /** Destination the operator can choose now (solid) or not (outline). */
  private chip(label: string, at: Pt, available: boolean, align: "left" | "right" = "left") {
    const { ctx } = this
    ctx.font = `600 11px ${FONT}`
    const w = ctx.measureText(label).width + 8
    const x = align === "left" ? at.x - 4 : at.x - w + 4
    ctx.fillStyle = available ? COLOR.preview : COLOR.bg
    ctx.fillRect(x, at.y - 8, w, 16)
    if (!available) {
      ctx.strokeStyle = COLOR.dim
      ctx.lineWidth = 1
      ctx.strokeRect(x + 0.5, at.y - 7.5, w - 1, 15)
    }
    this.text(label, x + 4, at.y, available ? COLOR.bg : COLOR.dim, 11, "left", 600)
  }

  private drawLineLabels(view: DiagramView) {
    const label = (str: string, x: number, y: number, align: "left" | "right", dest?: string) => {
      const at = { x: this.x(x), y: this.y(y) }
      const option = dest ? view.options.get(dest) : undefined
      if (option !== undefined) this.chip(str, at, option, align)
      else this.text(str, at.x, at.y, COLOR.text, 11, align, 600)
    }
    const up = Y.PF2 - 34 / Math.max(this.k, 0.4)
    const down = Y.PF3 + 34 / Math.max(this.k, 0.4)
    label("UP MAIN from West →", 4, up, "left")
    label("← DOWN MAIN to West", 4, down, "left", WEST)
    label("UP MAIN to East →", WORLD_W - 4, up, "right", EAST)
    label("← DOWN MAIN from East", WORLD_W - 4, down, "right")
  }

  // ─── Points ───────────────────────────────────────────────────────────────

  private pointLabelAt(end: PointEnd): Pt {
    const { layout } = this.engine
    const { at } = layout.nodes[end.node]
    const leg = layout.segments[end.reverse].poly.pts
    const far = end.legs === "right" ? leg[leg.length - 1] : leg[0]
    const side = far.y > at.y ? -1 : 1
    return {
      x: this.x(at.x) + (end.legs === "right" ? 14 : -14),
      y: this.y(at.y) + side * (this.lineW / 2 + 12),
    }
  }

  private drawPoints(view: DiagramView) {
    const { layout, interlocking } = this.engine
    const { ctx } = this
    const needed = new Set(view.check?.ok ? view.check.pointsToMove.map((p) => p.id) : [])
    for (const [id, def] of Object.entries(layout.points)) {
      const st = interlocking.points[id]
      const locked = interlocking.pointLock(id) !== null
      const blamed = view.blamed?.points.includes(id)
      const color = blamed ? COLOR.blocked : needed.has(id) ? COLOR.preview : locked ? COLOR.route : COLOR.text
      for (const end of def.ends) {
        const { at } = layout.nodes[end.node]
        const c = this.pointLabelAt(end)
        const mark = st.moving ? "·" : st.position === "NORMAL" ? "N" : "R"
        const label = this.k < 0.33 ? id : `${id} ${mark}${needed.has(id) ? `→${st.position === "NORMAL" ? "R" : "N"}` : ""}`
        ctx.font = `600 10px ${FONT}`
        const w = ctx.measureText(label).width + 6
        const visible = !st.moving || this.blink
        if (visible) {
          ctx.fillStyle = COLOR.bg
          ctx.fillRect(c.x - w / 2, c.y - 7, w, 14)
          this.text(label, c.x, c.y + 0.5, color, 10, "center", 600)
        }
        const focus = view.point === id || (this.hover?.kind === "point" && this.hover.id === id)
        if (locked || focus || needed.has(id) || blamed) {
          ctx.strokeStyle = focus && !locked ? COLOR.text : color
          ctx.lineWidth = focus ? 2 : 1
          ctx.strokeRect(c.x - w / 2, c.y - 7, w, 14)
        }
        ctx.fillStyle = st.moving ? COLOR.preview : color
        ctx.beginPath()
        ctx.arc(this.x(at.x), this.y(at.y), Math.max(2.2, this.lineW * 0.42), 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  // ─── Signals ──────────────────────────────────────────────────────────────

  private signalBox(id: string) {
    const sig = this.engine.layout.signals[id]
    const f = sig.dir === "UP" ? 1 : -1
    const r = Math.max(3, Math.min(5.5, 8 * this.k))
    const post = { x: this.x(sig.at.x), y: this.y(sig.at.y) }
    const lift = this.lineW / 2 + r + 5
    const y = post.y - f * lift
    const lamps = sig.kind === "shunt" ? 2 : 3
    return { f, r, post, y, center: { x: post.x + f * (r * lamps + 4), y } }
  }

  private drawSignals(view: DiagramView) {
    const { layout, interlocking } = this.engine
    const { ctx } = this
    for (const sig of Object.values(layout.signals)) {
      const { f, r, post, y } = this.signalBox(sig.id)
      const aspect = interlocking.aspects[sig.id]
      const lamps = lampsFor(sig.kind, aspect)
      const chosen = view.entry === sig.id
      const isExit = view.route?.exit === sig.id
      const hover = this.hover?.kind === "signal" && this.hover.id === sig.id
      const w = lamps.length * (2 * r + 2) + 3
      const x0 = f > 0 ? post.x + 4 : post.x - 4 - w

      ctx.strokeStyle = COLOR.text
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(post.x, post.y - f * (this.lineW / 2 + 1))
      ctx.lineTo(post.x, y)
      ctx.lineTo(post.x + f * 4, y)
      ctx.stroke()
      ctx.fillStyle = "#000"
      ctx.fillRect(x0, y - r - 2, w, 2 * r + 4)
      ctx.strokeStyle = chosen || isExit ? COLOR.preview : hover ? COLOR.text : "#46535d"
      ctx.lineWidth = chosen || isExit ? 2.5 : 1
      ctx.strokeRect(x0, y - r - 2, w, 2 * r + 4)
      lamps.forEach((color, i) => {
        ctx.fillStyle = color ?? COLOR.lampOff
        ctx.beginPath()
        ctx.arc(post.x + f * (4 + 2.5 + r + i * (2 * r + 2)), y, r, 0, Math.PI * 2)
        ctx.fill()
      })
      if (this.k > 0.2) {
        this.text(sig.id, post.x - f * 4, y, chosen || isExit ? COLOR.preview : COLOR.text, 11, f > 0 ? "right" : "left", 600)
      }
    }
  }

  // ─── Trains ───────────────────────────────────────────────────────────────

  /** The tag rides on the train, so it never hides a signal. A light engine carries it just behind. */
  private trainTagAt(t: Train): Pt {
    const { layout } = this.engine
    const behind = t.length * this.k > 60 ? t.length / 2 : t.length + 40 / this.k
    const front = t.poseAt(layout, 0)
    const p = behind > t.length ? { x: front.x - Math.cos(front.angle) * behind, y: front.y } : t.poseAt(layout, behind)
    return { x: Math.max(36, Math.min(this.w - 36, this.x(p.x))), y: this.y(p.y) }
  }

  private drawTrains(view: DiagramView) {
    const { layout, trains } = this.engine
    const { ctx } = this
    const len = 24 * this.k
    const wid = Math.max(6, 13 * this.k)
    for (const t of trains) {
      for (const v of t.vehicles(layout)) {
        ctx.save()
        ctx.translate(this.x(v.x), this.y(v.y))
        ctx.rotate(v.angle)
        ctx.fillStyle = v.kind === "loco" ? "#ffffff" : t.type === "FREIGHT" ? "#b08d6a" : "#9db4c4"
        ctx.fillRect(-len / 2, -wid / 2, len, wid)
        if (v.kind === "loco") {
          ctx.fillStyle = "#0b0f12"
          ctx.beginPath()
          ctx.moveTo(len / 2 - 1, 0)
          ctx.lineTo(0, -wid / 3)
          ctx.lineTo(0, wid / 3)
          ctx.fill()
        }
        ctx.restore()
      }
      const mid = t.poseAt(layout, t.length / 2)
      if (mid.x < -60 || mid.x > WORLD_W + 60) continue
      const c = this.trainTagAt(t)
      const label = t.dir === "UP" ? `${t.id} →` : `← ${t.id}`
      ctx.font = `700 11px ${FONT}`
      const w = ctx.measureText(label).width + 8
      const selected = view.train === t.id
      ctx.fillStyle = selected ? COLOR.preview : "#e6edf1"
      ctx.fillRect(c.x - w / 2, c.y - 7, w, 14)
      this.text(label, c.x, c.y + 0.5, "#0b0f12", 11, "center", 700)
    }
  }
}

function lampsFor(kind: string, aspect: SignalAspect): (string | null)[] {
  const lit = (a: SignalAspect[], c: string) => (a.includes(aspect) ? c : null)
  if (kind === "shunt") return [lit(["RED"], COLOR.red), lit(["YELLOW", "GREEN"], COLOR.yellow)]
  if (kind === "distant") {
    return [lit(["YELLOW", "DOUBLE_YELLOW"], COLOR.yellow), lit(["GREEN"], COLOR.green), lit(["DOUBLE_YELLOW"], COLOR.yellow)]
  }
  return [lit(["RED"], COLOR.red), lit(["GREEN"], COLOR.green), lit(["YELLOW"], COLOR.yellow)]
}

function slice(poly: Polyline, from: number, to: number): Pt[] {
  const a = sampleAt(poly, from)
  const b = sampleAt(poly, to)
  return [a, ...poly.pts.filter((_, i) => poly.cum[i] > from && poly.cum[i] < to), b]
}
