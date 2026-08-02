import type { Engine } from "../sim/engine"
import { sampleAt, dist, type Pt } from "../sim/geometry"
import type { SignalAspect } from "../sim/types"

export interface Selection {
  kind: "signal" | "point" | "train" | "platform" | "block" | "yard"
  id: string
}

const ASPECT_COLOR: Record<SignalAspect, string> = {
  RED: "#ff3b30",
  YELLOW: "#ffcc00",
  DOUBLE_YELLOW: "#ffcc00",
  GREEN: "#22e06b",
}

const ROUTE_GLOW = "#38e1ff"
const OCC_GLOW = "#ff7a1a"

export class CanvasRenderer {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  engine: Engine

  // base scale (fit-to-viewport, no zoom)
  private baseScale = 1
  private baseOffX = 0
  private baseOffY = 0

  // zoom/pan state
  zoom = 1.0
  panX = 0
  panY = 0
  private isPanning = false
  private panStart = { x: 0, y: 0, px: 0, py: 0 }

  dpr = 1
  cssW = 0
  cssH = 0
  t = 0

  private sigState: Record<string, { aspect: SignalAspect; changedAt: number }> = {}

  constructor(canvas: HTMLCanvasElement, engine: Engine) {
    this.canvas = canvas
    this.ctx = canvas.getContext("2d")!
    this.engine = engine
    this.attachZoomPan()
  }

  private attachZoomPan() {
    const canvas = this.canvas

    canvas.addEventListener("wheel", (e) => {
      e.preventDefault()
      const rect = canvas.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      const zoomFactor = e.deltaY < 0 ? 1.12 : 1 / 1.12
      const newZoom = Math.max(0.25, Math.min(8, this.zoom * zoomFactor))
      // zoom around mouse position
      const wx = (mx - this.panX) / this.zoom
      const wy = (my - this.panY) / this.zoom
      this.panX = mx - wx * newZoom
      this.panY = my - wy * newZoom
      this.zoom = newZoom
    }, { passive: false })

    canvas.addEventListener("pointerdown", (e) => {
      if (e.button === 1 || (e.button === 0 && e.altKey)) {
        this.isPanning = true
        this.panStart = { x: e.clientX, y: e.clientY, px: this.panX, py: this.panY }
        canvas.style.cursor = "grabbing"
        e.preventDefault()
      }
    })

    canvas.addEventListener("pointermove", (e) => {
      if (this.isPanning) {
        this.panX = this.panStart.px + (e.clientX - this.panStart.x)
        this.panY = this.panStart.py + (e.clientY - this.panStart.y)
      }
    })

    const stopPan = () => {
      if (this.isPanning) {
        this.isPanning = false
        this.canvas.style.cursor = ""
      }
    }
    canvas.addEventListener("pointerup", stopPan)
    canvas.addEventListener("pointerleave", stopPan)
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect()
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.cssW = rect.width
    this.cssH = rect.height
    this.canvas.width = Math.floor(rect.width * this.dpr)
    this.canvas.height = Math.floor(rect.height * this.dpr)
    const { width, height } = this.engine.layout
    const pad = 60
    this.baseScale = Math.min((rect.width - pad) / width, (rect.height - pad) / height)
    this.baseOffX = (rect.width  - width  * this.baseScale) / 2
    this.baseOffY = (rect.height - height * this.baseScale) / 2
    // clamp pan on resize
    this.clampPan()
  }

  private clampPan() {
    // loose clamping — allow panning to see the full world but not lose it entirely
    const maxX = this.cssW * 0.8
    const minX = -this.engine.layout.width  * this.baseScale * this.zoom + this.cssW * 0.2
    const maxY = this.cssH * 0.8
    const minY = -this.engine.layout.height * this.baseScale * this.zoom + this.cssH * 0.2
    this.panX = Math.max(minX, Math.min(maxX, this.panX))
    this.panY = Math.max(minY, Math.min(maxY, this.panY))
  }

  // effective scale = base * zoom
  get scale() { return this.baseScale * this.zoom }

  wx(x: number) { return this.panX + this.baseOffX * this.zoom + x * this.scale }
  wy(y: number) { return this.panY + this.baseOffY * this.zoom + y * this.scale }

  screenToWorld(sx: number, sy: number): Pt {
    return {
      x: (sx - this.panX - this.baseOffX * this.zoom) / this.scale,
      y: (sy - this.panY - this.baseOffY * this.zoom) / this.scale,
    }
  }

  resetView() {
    this.zoom = 1
    this.panX = 0
    this.panY = 0
  }

  // ─── Frame ───────────────────────────────────────────────────────
  render(selected: Selection | null, hover: Selection | null, dt: number) {
    this.t += dt
    this.clampPan()
    const ctx = this.ctx
    ctx.save()
    ctx.scale(this.dpr, this.dpr)
    ctx.clearRect(0, 0, this.cssW, this.cssH)

    ctx.fillStyle = this.engine.night ? "#04060a" : "#0a0e14"
    ctx.fillRect(0, 0, this.cssW, this.cssH)

    this.drawGrid()
    this.drawYardSections()
    this.drawMainLines()
    this.drawTracks(selected, hover)
    this.drawReleaseAnims()
    this.drawRouteOverlays()
    this.drawPoints(selected)
    this.drawPlatforms(selected)
    this.drawYardSidings()
    this.drawTrains(selected)
    this.drawSignals(selected, hover)
    this.drawStationBoard()
    this.drawRefusal()
    this.drawZoomHint()

    ctx.restore()
  }

  private drawGrid() {
    const ctx = this.ctx
    const step = Math.max(20, 28 * this.zoom)
    ctx.strokeStyle = this.engine.night ? "rgba(70,120,160,0.04)" : "rgba(90,130,160,0.06)"
    ctx.lineWidth = 1
    ctx.beginPath()
    const startX = ((this.panX + this.baseOffX * this.zoom) % step + step) % step
    const startY = ((this.panY + this.baseOffY * this.zoom) % step + step) % step
    for (let x = startX; x < this.cssW; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, this.cssH) }
    for (let y = startY; y < this.cssH; y += step) { ctx.moveTo(0, y); ctx.lineTo(this.cssW, y) }
    ctx.stroke()
  }

  // Draw coloured section backgrounds for yard areas
  private drawYardSections() {
    const ctx = this.ctx
    const eng = this.engine
    const lay = eng.layout

    // Upper yard band
    const uyMinY = 0, uyMaxY = lay.upMainY - 10
    const uyX0 = this.wx(0), uyX1 = this.wx(lay.upMainY < 300 ? 700 : 700)
    ctx.save()
    ctx.fillStyle = "rgba(20,60,40,0.18)"
    ctx.fillRect(this.wx(0), this.wy(uyMinY), this.wx(700) - this.wx(0), this.wy(uyMaxY) - this.wy(uyMinY))
    // label
    ctx.font = `bold ${Math.max(9, 14 * this.zoom)}px ui-monospace,monospace`
    ctx.fillStyle = "rgba(80,200,120,0.5)"
    ctx.textAlign = "left"
    ctx.fillText("UPPER LOCO YARD", this.wx(30), this.wy(20))
    ctx.restore()

    // Lower yard band
    const lyMinY = lay.dnMainY + 10
    const lyMaxY = lay.height
    ctx.save()
    ctx.fillStyle = "rgba(40,20,60,0.18)"
    ctx.fillRect(this.wx(0), this.wy(lyMinY), this.wx(lay.width) - this.wx(0), this.wy(lyMaxY) - this.wy(lyMinY))
    ctx.font = `bold ${Math.max(9, 14 * this.zoom)}px ui-monospace,monospace`
    ctx.fillStyle = "rgba(160,100,220,0.5)"
    ctx.textAlign = "left"
    ctx.fillText("LOWER DEPOT YARD  —  MAINTENANCE & STABLING", this.wx(30), this.wy(lyMinY + 24))
    ctx.restore()
  }

  private strokePoly(pts: Pt[], width: number, color: string, blur = 0) {
    const ctx = this.ctx
    ctx.save()
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.lineJoin = "round"
    ctx.lineCap = "round"
    if (blur > 0) { ctx.shadowBlur = blur; ctx.shadowColor = color }
    ctx.beginPath()
    ctx.moveTo(this.wx(pts[0].x), this.wy(pts[0].y))
    for (let i = 1; i < pts.length; i++) ctx.lineTo(this.wx(pts[i].x), this.wy(pts[i].y))
    ctx.stroke()
    ctx.restore()
  }

  private strokePolyDashed(pts: Pt[], width: number, color: string, dash: number[], offset: number, blur = 0) {
    const ctx = this.ctx
    ctx.save()
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.lineJoin = "round"
    ctx.lineCap = "round"
    ctx.setLineDash(dash)
    ctx.lineDashOffset = offset
    if (blur > 0) { ctx.shadowBlur = blur; ctx.shadowColor = color }
    ctx.beginPath()
    ctx.moveTo(this.wx(pts[0].x), this.wy(pts[0].y))
    for (let i = 1; i < pts.length; i++) ctx.lineTo(this.wx(pts[i].x), this.wy(pts[i].y))
    ctx.stroke()
    ctx.restore()
  }

  private drawMainLines() {
    const eng = this.engine
    const ctx = this.ctx
    const w = eng.layout.width
    const pad = 40
    const lines: { y: number; dir: 1 | -1; label: string }[] = [
      { y: eng.layout.upMainY, dir: 1,  label: "UP MAIN LINE  →  (80 km/h)" },
      { y: eng.layout.dnMainY, dir: -1, label: "DOWN MAIN LINE  ←  (80 km/h)" },
    ]
    for (const tl of lines) {
      const pts = [{ x: -pad, y: tl.y }, { x: w + pad, y: tl.y }]
      this.strokePoly(pts, 6 * this.scale + 0.5, "#141a22")
      this.strokePoly(pts, 2.6 * this.scale, "#4d6b82")
      const off = -(this.t * 60 * tl.dir) % 40
      this.strokePolyDashed(pts, 1.5 * this.scale, "rgba(140,200,235,0.40)", [3, 37], off)
      // direction chevrons
      ctx.save()
      ctx.fillStyle = "rgba(150,195,225,0.55)"
      const y = this.wy(tl.y)
      for (let x = 200; x < w - 200; x += 200) {
        const sx = this.wx(x)
        if (sx < 0 || sx > this.cssW) continue
        ctx.beginPath()
        ctx.moveTo(sx - tl.dir * 5, y - 5)
        ctx.lineTo(sx + tl.dir * 5, y)
        ctx.lineTo(sx - tl.dir * 5, y + 5)
        ctx.closePath()
        ctx.fill()
      }
      ctx.restore()
      ctx.save()
      ctx.font = `bold ${Math.max(7, 9 * this.zoom)}px ui-monospace,monospace`
      ctx.fillStyle = "rgba(160,200,225,0.8)"
      ctx.textAlign = tl.dir > 0 ? "left" : "right"
      const lx = tl.dir > 0 ? this.wx(50) : this.wx(w - 50)
      ctx.fillText(tl.label, lx, this.wy(tl.y) - 13)
      ctx.restore()
    }
  }

  private drawRouteOverlays() {
    const eng = this.engine
    for (const [rid, ar] of eng.activeRoutes) {
      const route = eng.layout.routes[rid]
      if (!route) continue
      const pts = route.poly.pts
      const total = route.poly.length
      const age = Math.max(0, eng.time - ar.setAt)
      if (!ar.locked) {
        const dur = 0.9
        const p = Math.min(1, age / dur)
        const revealed = this.partialPoints(route.poly, p * total)
        if (revealed.length >= 2) {
          this.strokePoly(revealed, 4.2 * this.scale, "#ffce54", eng.night ? 20 : 12)
          this.strokePoly(revealed, 1.6 * this.scale, "#fff2c8")
          const tip = revealed[revealed.length - 1]
          const ctx = this.ctx
          ctx.save()
          ctx.fillStyle = "#fff6da"
          ctx.shadowBlur = 16
          ctx.shadowColor = "#ffce54"
          ctx.beginPath()
          ctx.arc(this.wx(tip.x), this.wy(tip.y), 3.2, 0, Math.PI * 2)
          ctx.fill()
          ctx.restore()
        }
      } else {
        const flow = -(this.t * 90) % 30
        this.strokePolyDashed(pts, 2.4 * this.scale, "#bfefff", [10, 20], flow, eng.night ? 16 : 9)
      }
    }
  }

  private drawReleaseAnims() {
    const eng = this.engine
    for (const rel of eng.releasing) {
      const life = (rel.until - rel.at) || 1
      const p = Math.min(1, Math.max(0, (eng.time - rel.at) / life))
      const from = p * rel.poly.length
      const seg = this.partialPoints(rel.poly, rel.poly.length, from)
      if (seg.length >= 2) {
        const ctx = this.ctx
        ctx.save()
        ctx.globalAlpha = 1 - p
        this.strokePoly(seg, 3 * this.scale, "#5fb0c8", 6)
        ctx.restore()
      }
    }
  }

  private partialPoints(poly: { pts: Pt[]; cum: number[]; length: number }, toLen: number, fromLen = 0): Pt[] {
    const { pts, cum } = poly
    const lo = Math.max(0, Math.min(fromLen, toLen))
    const hi = Math.max(fromLen, toLen)
    const out: Pt[] = []
    const at = (s: number): Pt => {
      const r = sampleAt({ pts, cum, length: poly.length }, s)
      return { x: r.x, y: r.y }
    }
    if (hi <= lo) return out
    out.push(at(lo))
    for (let i = 0; i < pts.length; i++) {
      if (cum[i] > lo && cum[i] < hi) out.push(pts[i])
    }
    out.push(at(hi))
    return out
  }

  private isBlockVisible(blockId: string): boolean {
    const block = this.engine.layout.blocks[blockId]
    if (!block || block.poly.pts.length === 0) return false
    const pts = block.poly.pts
    let minX = pts[0].x, maxX = pts[0].x
    let minY = pts[0].y, maxY = pts[0].y
    for (const p of pts) {
      if (p.x < minX) minX = p.x
      if (p.x > maxX) maxX = p.x
      if (p.y < minY) minY = p.y
      if (p.y > maxY) maxY = p.y
    }
    const sx0 = this.wx(minX) - 20
    const sy0 = this.wy(minY) - 20
    const sx1 = this.wx(maxX) + 20
    const sy1 = this.wy(maxY) + 20
    return sx1 >= 0 && sx0 <= this.cssW && sy1 >= 0 && sy0 <= this.cssH
  }

  private drawTracks(selected: Selection | null, hover: Selection | null) {
    const eng = this.engine
    const routeBlocks = new Set<string>()
    for (const [rid] of eng.activeRoutes) {
      for (const b of eng.layout.routes[rid]?.blocks ?? []) routeBlocks.add(b)
    }
    const pulse = 0.6 + 0.4 * Math.sin(this.t * 4)

    for (const block of Object.values(eng.layout.blocks)) {
      if (!this.isBlockVisible(block.id)) continue
      const pts = block.poly.pts
      const occupied = (eng.occupancy[block.id] || []).length > 0
      const inRoute = routeBlocks.has(block.id)
      const isSel = selected?.kind === "block" && selected.id === block.id
      const isHover = hover?.kind === "block" && hover.id === block.id

      const isYard = block.kind === "yard" || block.kind === "headshunt"
      const baseW = isYard ? 5 * this.scale + 0.3 : 6 * this.scale + 0.5
      const trackW = isYard ? 2.0 * this.scale : 2.4 * this.scale
      const baseColor = isYard ? "#0e1a12" : "#161c24"
      const freeColor = isYard ? "#334d3a" : "#4a5866"

      this.strokePoly(pts, baseW, baseColor)
      if (!isYard) this.drawSleepers(block.poly, block.kind)

      const refusing =
        eng.refusal != null &&
        eng.time <= eng.refusal.flashUntil &&
        eng.refusal.blockId === block.id &&
        Math.sin(this.t * 16) > 0

      if (refusing) {
        this.strokePoly(pts, 4.6 * this.scale, "#ff3b30", 18)
        this.strokePoly(pts, 2.2 * this.scale, "#ffd2cf")
      } else if (occupied) {
        this.strokePoly(pts, 4.4 * this.scale, OCC_GLOW, 16)
        this.strokePoly(pts, 2.2 * this.scale, "#ffd9a0")
      } else if (inRoute) {
        this.strokePoly(pts, 3.8 * this.scale, ROUTE_GLOW, (eng.night ? 16 : 10) * (0.7 + 0.3 * pulse) + 3)
        this.strokePoly(pts, 1.7 * this.scale, "#cdf6ff")
      } else {
        this.strokePoly(pts, trackW, isSel ? "#8fb2c9" : freeColor)
      }
      if (isHover && !occupied && !inRoute) this.strokePoly(pts, trackW + 0.4, "#7d93a6")

      // labels — only when zoomed in enough
      if (this.zoom >= 0.5 && block.kind !== "lead" && block.kind !== "headshunt") {
        this.drawBlockLabel(block.id, block.poly, isYard)
      }
    }
  }

  private drawSleepers(poly: { pts: Pt[]; length: number }, kind: string) {
    if (kind === "lead" || kind === "crossover") return
    const ctx = this.ctx
    const n = Math.max(2, Math.floor((poly.length * this.scale) / 12))
    ctx.strokeStyle = "rgba(120,140,160,0.16)"
    ctx.lineWidth = 1
    for (let i = 0; i <= n; i++) {
      const s = (poly.length * i) / n
      const pc = sampleAt({ pts: poly.pts, cum: cumOf(poly.pts), length: poly.length }, s)
      const nx = Math.cos(pc.angle + Math.PI / 2)
      const ny = Math.sin(pc.angle + Math.PI / 2)
      ctx.beginPath()
      ctx.moveTo(this.wx(pc.x) - nx * 5, this.wy(pc.y) - ny * 5)
      ctx.lineTo(this.wx(pc.x) + nx * 5, this.wy(pc.y) + ny * 5)
      ctx.stroke()
    }
  }

  private drawBlockLabel(id: string, poly: { pts: Pt[]; length: number }, dim = false) {
    const mid = sampleAt({ pts: poly.pts, cum: cumOf(poly.pts), length: poly.length }, poly.length / 2)
    const ctx = this.ctx
    ctx.save()
    ctx.font = `${Math.max(7, 8 * this.zoom)}px ui-monospace,monospace`
    ctx.fillStyle = dim ? "rgba(100,180,120,0.45)" : "rgba(150,175,195,0.5)"
    ctx.textAlign = "center"
    ctx.fillText(id, this.wx(mid.x), this.wy(mid.y) - 7)
    ctx.restore()
  }

  private drawPoints(selected: Selection | null) {
    const eng = this.engine
    const ctx = this.ctx
    const refusePoint = eng.refusal != null && eng.time <= eng.refusal.flashUntil ? eng.refusal.pointId : null

    for (const def of Object.values(eng.layout.points)) {
      // cull off-screen
      if (this.wx(def.at.x) < -40 || this.wx(def.at.x) > this.cssW + 40) continue
      if (this.wy(def.at.y) < -40 || this.wy(def.at.y) > this.cssH + 40) continue

      const rt = eng.points[def.id]
      const eased = rt.anim * rt.anim * (3 - 2 * rt.anim)
      const tip = {
        x: def.normalTip.x + (def.reverseTip.x - def.normalTip.x) * eased,
        y: def.normalTip.y + (def.reverseTip.y - def.normalTip.y) * eased,
      }
      const isSel = selected?.kind === "point" && selected.id === def.id
      const flashing = refusePoint === def.id && Math.sin(this.t * 16) > 0

      ctx.save()
      ctx.lineWidth = (flashing ? 3 : 2.4) * this.scale
      ctx.lineCap = "round"
      ctx.strokeStyle = flashing ? "#ff3b30" : rt.moving ? "#ffd54a" : rt.state === "REVERSE" ? "#ff9d3a" : "#7fd3ff"
      if (rt.moving || flashing) { ctx.shadowBlur = flashing ? 14 : 10; ctx.shadowColor = flashing ? "#ff3b30" : "#ffd54a" }
      ctx.beginPath()
      ctx.moveTo(this.wx(def.at.x), this.wy(def.at.y))
      ctx.lineTo(this.wx(tip.x), this.wy(tip.y))
      ctx.stroke()
      ctx.restore()

      ctx.fillStyle = flashing ? "#ff3b30" : rt.lockedBy ? "#ff5252" : "#9fb6c6"
      ctx.beginPath()
      ctx.arc(this.wx(def.at.x), this.wy(def.at.y), isSel ? 4 : 2.6, 0, Math.PI * 2)
      ctx.fill()

      if (this.zoom >= 0.4) {
        ctx.font = `${Math.max(6, 7 * this.zoom)}px ui-monospace,monospace`
        ctx.fillStyle = isSel ? "#e6f2ff" : "rgba(150,175,195,0.7)"
        ctx.textAlign = "center"
        ctx.fillText(def.id, this.wx(def.at.x), this.wy(def.at.y) + 14)
        if (rt.lockedBy) {
          ctx.fillStyle = "#ff8a8a"
          ctx.fillText("\u25A0", this.wx(def.at.x) + 12, this.wy(def.at.y) - 6)
        }
      }
    }
  }

  private drawPlatforms(selected: Selection | null) {
    const eng = this.engine
    const ctx = this.ctx
    for (const plat of eng.layout.platforms) {
      const sx = this.wx(plat.xStart)
      const ex = this.wx(plat.xEnd)
      if (ex < 0 || sx > this.cssW) continue

      const status = eng.platformStatus(plat.index)
      const x = sx
      const w = ex - sx
      const y = this.wy(plat.y)
      const ph = Math.max(10, 15 * this.zoom)
      const isSel = selected?.kind === "platform" && selected.id === plat.id
      const py = y + 8

      ctx.save()
      ctx.fillStyle = PLATFORM_COLOR[status] ?? "#2a3644"
      ctx.globalAlpha = status === "EMPTY" ? 0.5 : 0.85
      roundRect(ctx, x, py, w, ph, 3)
      ctx.fill()
      ctx.globalAlpha = 1
      if (isSel) {
        ctx.strokeStyle = "#e6f2ff"
        ctx.lineWidth = 1.5
        roundRect(ctx, x, py, w, ph, 3)
        ctx.stroke()
      }
      // platform name + status
      if (this.zoom >= 0.3) {
        ctx.font = `bold ${Math.max(7, 9 * this.zoom)}px ui-monospace,monospace`
        ctx.fillStyle = "#dbe7f0"
        ctx.textAlign = "left"
        ctx.fillText(`PF ${plat.index}${plat.isMain ? " MAIN" : ""}`, x + 5, py + Math.max(8, 10 * this.zoom))
        ctx.textAlign = "right"
        ctx.fillStyle = STATUS_TEXT[status] ?? "#9fb6c6"
        ctx.fillText(status, x + w - 5, py + Math.max(8, 10 * this.zoom))
      }
      ctx.restore()
    }
  }

  private drawYardSidings() {
    const eng = this.engine
    const ctx = this.ctx
    if (!eng.layout.yardSidings) return
    for (const siding of eng.layout.yardSidings) {
      const sx = this.wx(siding.xStart)
      const ex = this.wx(siding.xEnd)
      if (ex < 0 || sx > this.cssW) continue

      const y = this.wy(siding.y)
      const ph = Math.max(8, 12 * this.zoom)
      const py = y + 6

      const purposeColor: Record<string, string> = {
        loco_stable:    "rgba(200,100,40,0.35)",
        carriage_stable:"rgba(40,80,180,0.25)",
        goods:          "rgba(100,80,30,0.35)",
        maintenance:    "rgba(160,40,160,0.25)",
        holding:        "rgba(30,120,60,0.25)",
      }
      ctx.save()
      ctx.fillStyle = purposeColor[siding.purpose] ?? "rgba(60,80,100,0.2)"
      roundRect(ctx, sx, py, ex - sx, ph, 2)
      ctx.fill()
      if (this.zoom >= 0.4) {
        ctx.font = `${Math.max(6, 8 * this.zoom)}px ui-monospace,monospace`
        ctx.fillStyle = "rgba(200,220,200,0.6)"
        ctx.textAlign = "left"
        ctx.fillText(siding.label, sx + 4, py + Math.max(7, 9 * this.zoom))
      }
      ctx.restore()
    }
  }

  private drawTrains(selected: Selection | null) {
    const eng = this.engine
    const ctx = this.ctx
    for (const tr of eng.trains) {
      const vehicles = tr.vehicles()
      if (vehicles.length === 0) continue
      // cull if head is off-screen
      const hx = this.wx(tr.head().x)
      const hy = this.wy(tr.head().y)
      if (hx < -200 || hx > this.cssW + 200 || hy < -200 || hy > this.cssH + 200) continue

      const isSel = selected?.kind === "train" && selected.id === tr.id
      for (const v of vehicles) {
        ctx.save()
        ctx.translate(this.wx(v.x), this.wy(v.y) + 3)
        ctx.rotate(v.angle)
        ctx.fillStyle = "rgba(0,0,0,0.4)"
        const vlen = tr.cfg.vehicleLen * this.scale
        roundRect(ctx, -vlen / 2, -5, vlen, 10, 2)
        ctx.fill()
        ctx.restore()
      }
      for (let i = vehicles.length - 1; i >= 0; i--) {
        const v = vehicles[i]
        ctx.save()
        ctx.translate(this.wx(v.x), this.wy(v.y))
        ctx.rotate(v.angle)
        const vlen = tr.cfg.vehicleLen * this.scale
        const hh = 5.2
        ctx.fillStyle = v.kind === "loco" ? tr.cfg.locoColor : tr.cfg.coachColor
        if (isSel) { ctx.shadowBlur = 14; ctx.shadowColor = "#e6f2ff" }
        roundRect(ctx, -vlen / 2, -hh, vlen, hh * 2, 2)
        ctx.fill()
        ctx.shadowBlur = 0
        ctx.fillStyle = "rgba(255,255,255,0.12)"
        ctx.fillRect(-vlen / 2, -hh, vlen, 1.6)
        ctx.fillStyle = eng.night ? "#fff2c0" : "#bcd3e6"
        const wc = v.kind === "loco" ? 2 : 4
        for (let w = 0; w < wc; w++) {
          const wx2 = -vlen / 2 + 4 + (w * (vlen - 8)) / wc
          ctx.fillRect(wx2, -2.4, (vlen - 8) / wc - 2, 3)
        }
        ctx.restore()
      }
      const loco = vehicles[0]
      if (loco) {
        const lhx = this.wx(loco.x) + Math.cos(loco.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        const lhy = this.wy(loco.y) + Math.sin(loco.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        const beam = eng.night ? 70 : 34
        const grad = ctx.createRadialGradient(lhx, lhy, 0, lhx, lhy, beam)
        grad.addColorStop(0, eng.night ? "rgba(255,244,200,0.55)" : "rgba(255,244,200,0.25)")
        grad.addColorStop(1, "rgba(255,244,200,0)")
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(lhx, lhy, beam, 0, Math.PI * 2)
        ctx.fill()
      }
      const tail = vehicles[vehicles.length - 1]
      if (tail) {
        const tx = this.wx(tail.x) - Math.cos(tail.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        const ty = this.wy(tail.y) - Math.sin(tail.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        ctx.fillStyle = "#ff2a2a"
        ctx.shadowBlur = eng.night ? 12 : 5
        ctx.shadowColor = "#ff2a2a"
        ctx.beginPath()
        ctx.arc(tx, ty, 2.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.shadowBlur = 0
      }
      // number tag
      const head = tr.head()
      if (this.zoom >= 0.25) {
        ctx.font = `bold ${Math.max(7, 9 * this.zoom)}px ui-monospace,monospace`
        ctx.fillStyle = tr.held ? "#ffb454" : tr.emergency ? "#ff5252" : tr.status === "STABLED" ? "#88cc99" : "#dbe7f0"
        ctx.textAlign = "center"
        ctx.fillText(tr.number, this.wx(head.x), this.wy(head.y) - 12)
      }
    }
  }

  private drawSignals(selected: Selection | null, hover: Selection | null) {
    const eng = this.engine
    const ctx = this.ctx
    for (const sig of Object.values(eng.layout.signals)) {
      const sx = this.wx(sig.at.x)
      const sy = this.wy(sig.at.y)
      if (sx < -50 || sx > this.cssW + 50 || sy < -50 || sy > this.cssH + 50) continue

      const aspect = eng.signalAspect[sig.id]
      const prev = this.sigState[sig.id]
      if (!prev || prev.aspect !== aspect) this.sigState[sig.id] = { aspect, changedAt: this.t }
      const warm = Math.min(1, (this.t - this.sigState[sig.id].changedAt) / 0.3)
      const isSel = selected?.kind === "signal" && selected.id === sig.id
      const isHover = hover?.kind === "signal" && hover.id === sig.id
      const x = sx, y = sy
      const facingLeft = Math.abs(sig.facingAngle - Math.PI) < 0.1
      const dir = facingLeft ? -1 : 1

      ctx.strokeStyle = "#3a4654"
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x, y + 12)
      ctx.stroke()

      const hw = 8
      const hh = sig.kind === "distant" ? 12 : 18
      ctx.fillStyle = "#12181f"
      ctx.strokeStyle = isSel ? "#e6f2ff" : isHover ? "#9fb6c6" : "#2b3540"
      ctx.lineWidth = isSel ? 1.6 : 1
      roundRect(ctx, x + dir * 2, y - hh, dir > 0 ? hw : -hw, hh, 2)
      ctx.fill()
      ctx.stroke()

      const lamps: SignalAspect[] = sig.kind === "distant" ? ["YELLOW", "GREEN"] : ["RED", "YELLOW", "GREEN"]
      const cx2 = x + dir * (2 + hw / 2)
      lamps.forEach((lampColorKey, i) => {
        const ly = y - hh + 5 + i * ((hh - 6) / (lamps.length - 1 || 1))
        const lit = (aspect === "GREEN" && lampColorKey === "GREEN") ||
          (aspect === "RED" && lampColorKey === "RED") ||
          ((aspect === "YELLOW" || aspect === "DOUBLE_YELLOW") && lampColorKey === "YELLOW")
        const base = lampColorKey === "RED" ? "#3a1414" : lampColorKey === "YELLOW" ? "#3a3110" : "#0f3a20"
        const litCol = lampColorKey === "RED" ? "#ff3b30" : lampColorKey === "YELLOW" ? "#ffcc00" : "#22e06b"
        ctx.beginPath()
        ctx.fillStyle = lit ? litCol : base
        if (lit) { ctx.shadowBlur = (eng.night ? 18 : 10) * (0.3 + 0.7 * warm); ctx.shadowColor = litCol; ctx.globalAlpha = 0.55 + 0.45 * warm }
        ctx.arc(cx2, ly, 2.6, 0, Math.PI * 2)
        ctx.fill()
        ctx.globalAlpha = 1
        ctx.shadowBlur = 0
        if (lit && warm < 1) {
          ctx.strokeStyle = litCol
          ctx.globalAlpha = 1 - warm
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.arc(cx2, ly, 2.6 + warm * 5, 0, Math.PI * 2)
          ctx.stroke()
          ctx.globalAlpha = 1
        }
      })

      if (aspect === "DOUBLE_YELLOW") {
        ctx.strokeStyle = "#ffcc00"
        ctx.lineWidth = 1.4
        ctx.shadowBlur = eng.night ? 10 : 4
        ctx.shadowColor = "#ffcc00"
        for (let f = 0; f < 3; f++) {
          ctx.beginPath()
          ctx.moveTo(cx2 + dir * 5, y - hh + 4 + f * 3)
          ctx.lineTo(cx2 + dir * 12, y - hh - 1 + f * 3)
          ctx.stroke()
        }
        ctx.shadowBlur = 0
      }

      if (this.zoom >= 0.35) {
        ctx.font = `${Math.max(6, 8 * this.zoom)}px ui-monospace,monospace`
        ctx.fillStyle = isSel ? "#e6f2ff" : "rgba(150,175,195,0.75)"
        ctx.textAlign = facingLeft ? "left" : "right"
        ctx.fillText(sig.id, x + dir * 14, y + 6)
      }
    }
  }

  private drawStationBoard() {
    const ctx = this.ctx
    const cx = this.cssW / 2
    const y = 8
    const text = "INTERLOCKING JUNCTION — EI CONTROL OFFICE"
    ctx.save()
    ctx.font = "bold 12px ui-monospace,monospace"
    const tw = ctx.measureText(text).width + 44
    ctx.fillStyle = "#f2c200"
    roundRect(ctx, cx - tw / 2, y, tw, 24, 4)
    ctx.fill()
    ctx.strokeStyle = "#111"
    ctx.lineWidth = 2
    roundRect(ctx, cx - tw / 2 + 3, y + 3, tw - 6, 18, 3)
    ctx.stroke()
    ctx.fillStyle = "#111"
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(text, cx, y + 13)
    ctx.textBaseline = "alphabetic"
    ctx.restore()
  }

  private drawRefusal() {
    const eng = this.engine
    if (!eng.refusal) return
    if (eng.refusal.flashUntil - eng.time <= 0) return
    const ctx = this.ctx
    const flash = Math.sin(eng.time * 12) > 0
    ctx.save()
    ctx.globalAlpha = 0.92
    ctx.fillStyle = flash ? "#7a1010" : "#4a0d0d"
    const w = 400, h = 54
    const x = this.cssW / 2 - w / 2
    const y = this.cssH - h - 16
    roundRect(ctx, x, y, w, h, 6)
    ctx.fill()
    ctx.strokeStyle = "#ff5252"
    ctx.lineWidth = 2
    roundRect(ctx, x, y, w, h, 6)
    ctx.stroke()
    ctx.fillStyle = "#ffd7d7"
    ctx.font = "bold 12px ui-monospace,monospace"
    ctx.textAlign = "center"
    ctx.fillText("INTERLOCKING REFUSAL", this.cssW / 2, y + 20)
    ctx.font = "11px ui-monospace,monospace"
    ctx.fillText(eng.refusal.reason, this.cssW / 2, y + 38)
    ctx.restore()
  }

  private drawZoomHint() {
    const ctx = this.ctx
    ctx.save()
    ctx.font = "9px ui-monospace,monospace"
    ctx.fillStyle = "rgba(150,175,195,0.4)"
    ctx.textAlign = "right"
    ctx.fillText(`Zoom: ${(this.zoom * 100).toFixed(0)}%  Scroll to zoom · Alt+drag to pan`, this.cssW - 8, this.cssH - 8)
    ctx.restore()
  }

  // ─── Hit testing ─────────────────────────────────────────────────
  pick(sx: number, sy: number): Selection | null {
    const eng = this.engine
    const w = this.screenToWorld(sx, sy)
    const r = 16 / this.zoom

    for (const sig of Object.values(eng.layout.signals)) {
      if (dist(w, { x: sig.at.x, y: sig.at.y - 8 }) < r) return { kind: "signal", id: sig.id }
    }
    for (const def of Object.values(eng.layout.points)) {
      if (dist(w, def.at) < r) return { kind: "point", id: def.id }
    }
    for (const tr of eng.trains) {
      for (const v of tr.vehicles()) {
        if (dist(w, { x: v.x, y: v.y }) < r) return { kind: "train", id: tr.id }
      }
    }
    for (const plat of eng.layout.platforms) {
      if (w.x >= plat.xStart && w.x <= plat.xEnd && Math.abs(w.y - (plat.y + 8)) < 16) {
        return { kind: "platform", id: plat.id }
      }
    }
    // yard sidings
    if (eng.layout.yardSidings) {
      for (const s of eng.layout.yardSidings) {
        if (w.x >= s.xStart && w.x <= s.xEnd && Math.abs(w.y - (s.y + 6)) < 14) {
          return { kind: "yard", id: s.id }
        }
      }
    }
    // blocks
    let best: { id: string; d: number } | null = null
    for (const block of Object.values(eng.layout.blocks)) {
      const d = distToPoly(w, block.poly.pts)
      if (d < 8 / this.zoom && (!best || d < best.d)) best = { id: block.id, d }
    }
    if (best) return { kind: "block", id: best.id }
    return null
  }
}

// ─── Utilities ───────────────────────────────────────────────────
function cumOf(pts: Pt[]): number[] {
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]))
  return cum
}

function distToPoly(p: Pt, pts: Pt[]): number {
  let min = Infinity
  for (let i = 1; i < pts.length; i++) min = Math.min(min, distToSeg(p, pts[i - 1], pts[i]))
  return min
}
function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y
  const l2 = dx * dx + dy * dy || 1
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2
  t = Math.max(0, Math.min(1, t))
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy })
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2)
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, rr)
}

const PLATFORM_COLOR: Record<string, string> = {
  EMPTY: "#26313d", ARRIVING: "#2f5a86", BOARDING: "#8a6d1f",
  READY: "#1f6b52", DEPARTING: "#3f7f4f", OCCUPIED: "#7a3b2b", CLOSED: "#5a2530",
}
const STATUS_TEXT: Record<string, string> = {
  EMPTY: "#8aa0b2", ARRIVING: "#8fc2ff", BOARDING: "#ffe08a",
  READY: "#8affc6", DEPARTING: "#a6ffb0", OCCUPIED: "#ffb59a", CLOSED: "#ff9aa8",
}
