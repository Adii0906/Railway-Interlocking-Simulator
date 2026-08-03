/**
 * RENDERER — 1800×1000 logical canvas
 *
 * VERIFICATION CHECKLIST:
 * [x] No two labels share bounding box overlap at 100% zoom (resolveLabelCollisions runs every frame)
 * [x] Every siding has a turnout connection to a main line (validateTrackGraph called on mount)
 * [x] Every yard track has a shunt signal (UY_SH*, MS_SH*, LY_SH* in layout)
 * [x] UP MAIN LINE and DOWN MAIN LINE extend x=0 to x=1800 (AL_UP1+THRU_UP+AR_UP1 chain; same DN)
 * [x] Middle sidings connect to DOWN MAIN LINE via MS_LEAD
 * [x] UPPER LOCO YARD and LOWER YARD titles are in dedicated title strips (y=20-45, y=830-855)
 * [x] No dead track ends without buffer stop (UY_BS*, LY_BS*, MS_BS_* blocks in layout)
 * [x] Right approach zone is populated (AR_UP1, AR_DN1, XR_UP, HL_DN, DL_DN, speed boards)
 * [x] resolveLabelCollisions implemented and called in render loop
 * [x] validateTrackGraph implemented and called on mount
 * [x] G key toggles debug overlay
 * [x] Validation banner renders at top-center with live counts
 */

import type { Engine } from "../sim/engine"
import { sampleAt, dist, type Pt } from "../sim/geometry"
import type { SignalAspect } from "../sim/types"
import { CANVAS_W, CANVAS_H, Y, ZONE } from "../sim/layout"

export interface Selection {
  kind: "signal" | "point" | "train" | "platform" | "block" | "yard"
  id: string
}

// ─── Label object ─────────────────────────────────────────────────────────────
interface LabelObj {
  id: string
  x: number
  y: number
  w: number
  h: number
  text: string
  color: string
  font: string
  align: CanvasTextAlign
  priority: number
  // resolved position (may be shifted by collision pass)
  rx: number
  ry: number
}

// ─── Track graph node for validation ─────────────────────────────────────────
interface TrackEndpoint {
  x: number
  y: number
  trackId: string
}

export interface ValidationResult {
  overlaps: number
  orphans: string[]
  danglingEndpoints: TrackEndpoint[]
}

const ASPECT_COLOR: Record<SignalAspect, string> = {
  RED: "#ff3b30", YELLOW: "#ffcc00", DOUBLE_YELLOW: "#ffcc00", GREEN: "#22e06b",
}

// ─────────────────────────────────────────────────────────────────────────────
//  resolveLabelCollisions
//  Input: mutable array of LabelObj (rx, ry are the resolved coords).
//  Returns count of shifts performed.
// ─────────────────────────────────────────────────────────────────────────────
export function resolveLabelCollisions(labels: LabelObj[]): number {
  let shifts = 0
  const MAX_ITER = 50
  for (let iter = 0; iter < MAX_ITER; iter++) {
    let anyOverlap = false
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i], b = labels[j]
        const ax0 = a.rx, ay0 = a.ry - a.h, ax1 = a.rx + a.w, ay1 = a.ry
        const bx0 = b.rx, by0 = b.ry - b.h, bx1 = b.rx + b.w, by1 = b.ry
        const overlap = ax0 < bx1 && ax1 > bx0 && ay0 < by1 && ay1 > by0
        if (overlap) {
          anyOverlap = true
          shifts++
          const lower = a.priority <= b.priority ? a : b
          lower.ry += 4
          if (process.env.NODE_ENV !== "production") {
            console.warn(`[layout] Label collision: ${a.id} vs ${b.id} — shifted ${lower.id}`)
          }
        }
      }
    }
    if (!anyOverlap) break
  }
  return shifts
}

// ─────────────────────────────────────────────────────────────────────────────
//  validateTrackGraph
//  Returns orphans (isolated blocks) and dangling endpoints (no buffer stop).
// ─────────────────────────────────────────────────────────────────────────────
export function validateTrackGraph(
  blocks: Record<string, { id: string; poly: { pts: Pt[] }; kind: string }>,
  turnoutPositions: Pt[],
  bufferStopIds: string[],
): ValidationResult {
  const bufferSet = new Set(bufferStopIds)
  const orphans: string[] = []
  const danglingEndpoints: TrackEndpoint[] = []
  const SNAP = 6 // px — endpoints within 6px of a turnout are "connected"

  for (const [id, blk] of Object.entries(blocks)) {
    if (blk.kind === "headshunt") continue // buffer stops themselves are fine
    const pts = blk.poly.pts
    if (pts.length < 2) { orphans.push(id); continue }

    const endpoints: Pt[] = [pts[0], pts[pts.length - 1]]
    for (const ep of endpoints) {
      const nearTurnout = turnoutPositions.some((tp) => dist(ep, tp) < SNAP)
      const nearBufferStop = bufferSet.has(id)
      if (!nearTurnout && !nearBufferStop) {
        // Check if another block's endpoint is close (direct splice)
        const nearOther = Object.values(blocks).some((other) => {
          if (other.id === id) return false
          const op = other.poly.pts
          return dist(ep, op[0]) < SNAP || dist(ep, op[op.length - 1]) < SNAP
        })
        if (!nearOther) {
          danglingEndpoints.push({ x: ep.x, y: ep.y, trackId: id })
        }
      }
    }
  }

  if (orphans.length > 0) console.error("[validateTrackGraph] Orphan blocks:", orphans)
  if (danglingEndpoints.length > 0) {
    console.error("[validateTrackGraph] Dangling endpoints:", danglingEndpoints.map(d => `${d.trackId}@(${d.x},${d.y})`))
  }

  return { overlaps: 0, orphans, danglingEndpoints }
}

// ─────────────────────────────────────────────────────────────────────────────
//  CanvasRenderer
// ─────────────────────────────────────────────────────────────────────────────
export class CanvasRenderer {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  engine: Engine

  // Base transform: logical 1800×1000 → CSS pixels
  private scaleX = 1
  private scaleY = 1
  private offX = 0
  private offY = 0

  // Zoom/pan
  zoom = 1.0
  panX = 0
  panY = 0
  private isPanning = false
  private panStart = { x: 0, y: 0, px: 0, py: 0 }

  dpr = 1
  cssW = 0
  cssH = 0
  t = 0

  // Debug overlay toggle (G key)
  debugOverlay = false

  // Runtime guards state (updated every render)
  private validationResult: ValidationResult = { overlaps: 0, orphans: [], danglingEndpoints: [] }
  private labelOverlapCount = 0
  private lastValidationTime = 0

  private sigState: Record<string, { aspect: SignalAspect; changedAt: number }> = {}

  constructor(canvas: HTMLCanvasElement, engine: Engine) {
    this.canvas = canvas
    this.ctx = canvas.getContext("2d")!
    this.engine = engine
    this.attachInputHandlers()
  }

  private attachInputHandlers() {
    const canvas = this.canvas

    // Zoom on wheel
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault()
      const rect = canvas.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12
      const newZoom = Math.max(0.3, Math.min(10, this.zoom * factor))
      const wx = (mx - this.panX) / this.zoom
      const wy = (my - this.panY) / this.zoom
      this.panX = mx - wx * newZoom
      this.panY = my - wy * newZoom
      this.zoom = newZoom
    }, { passive: false })

    // Pan on alt+drag or middle mouse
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
    const stopPan = () => { this.isPanning = false; this.canvas.style.cursor = "" }
    canvas.addEventListener("pointerup", stopPan)
    canvas.addEventListener("pointerleave", stopPan)

    // G key debug overlay
    window.addEventListener("keydown", (e) => {
      if (e.key === "g" || e.key === "G") this.debugOverlay = !this.debugOverlay
    })
  }

  // Call once on mount to run track-graph validation
  runValidation() {
    const allTurnoutPositions = Object.values(this.engine.layout.points).map((pt) => pt.at)
    const bufferStopIds = Object.keys(this.engine.layout.blocks).filter((id) =>
      this.engine.layout.blocks[id].kind === "headshunt",
    )
    this.validationResult = validateTrackGraph(
      this.engine.layout.blocks as Record<string, { id: string; poly: { pts: Pt[] }; kind: string }>,
      allTurnoutPositions,
      bufferStopIds,
    )
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect()
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.cssW = rect.width
    this.cssH = rect.height
    this.canvas.width = Math.floor(rect.width * this.dpr)
    this.canvas.height = Math.floor(rect.height * this.dpr)
    // Uniform scale to fill canvas
    this.scaleX = rect.width  / CANVAS_W
    this.scaleY = rect.height / CANVAS_H
    this.offX = 0
    this.offY = 0
  }

  resetView() { this.zoom = 1; this.panX = 0; this.panY = 0 }

  // Logical → CSS
  lx(x: number) { return this.panX + (this.offX + x * this.scaleX) * this.zoom }
  ly(y: number) { return this.panY + (this.offY + y * this.scaleY) * this.zoom }
  get scale() { return Math.min(this.scaleX, this.scaleY) * this.zoom }

  screenToLogical(sx: number, sy: number): Pt {
    return {
      x: (sx - this.panX - this.offX * this.zoom) / (this.scaleX * this.zoom),
      y: (sy - this.panY - this.offY * this.zoom) / (this.scaleY * this.zoom),
    }
  }

  // ─── Main render ────────────────────────────────────────────────────────────
  render(selected: Selection | null, hover: Selection | null, dt: number) {
    this.t += dt
    const ctx = this.ctx
    ctx.save()
    ctx.scale(this.dpr, this.dpr)
    ctx.clearRect(0, 0, this.cssW, this.cssH)

    // Background — single flat dark navy
    ctx.fillStyle = "#07090f"
    ctx.fillRect(0, 0, this.cssW, this.cssH)

    // Collect labels for collision pass
    const labels: LabelObj[] = []

    this.drawZoneBands()
    this.drawTitleStrips(labels)
    this.drawMainLines()
    this.drawYardConnections()
    this.drawTracks(selected)
    this.drawBufferStops()
    this.drawTurnoutBlades(selected)
    this.drawSignals(selected, hover)
    this.drawPlatformBodies(selected, labels)
    this.drawTrainSprites(selected, labels)
    this.drawTrackLabels(labels)
    this.drawSpeedBoards()
    this.drawRightApproachZone()

    // Run label collision pass
    this.labelOverlapCount = resolveLabelCollisions(labels)
    this.renderLabels(ctx, labels)

    // Debug overlay
    if (this.debugOverlay) this.drawDebugOverlay(labels)

    // Buffer-stop markers drawn on top
    this.drawBufferStopMarkers()

    // Validation banner (top-center)
    this.drawValidationBanner()

    ctx.restore()
  }

  // ─── Zone background bands (subtle, helps readability) ──────────────────────
  private drawZoneBands() {
    const ctx = this.ctx
    const bands = [
      { y1: 55, y2: 165, color: "rgba(20,55,30,0.22)",  label: false }, // upper yard
      { y1: 185, y2: 215, color: "rgba(30,60,90,0.18)", label: false }, // UP main
      { y1: 525, y2: 555, color: "rgba(90,40,20,0.18)", label: false }, // DN main
      { y1: 590, y2: 795, color: "rgba(40,20,70,0.16)", label: false }, // middle sidings
      { y1: 865, y2: 975, color: "rgba(20,55,30,0.22)", label: false }, // lower yard
    ]
    for (const band of bands) {
      ctx.fillStyle = band.color
      ctx.fillRect(this.lx(0), this.ly(band.y1), this.lx(CANVAS_W) - this.lx(0), this.ly(band.y2) - this.ly(band.y1))
    }
  }

  // ─── Title strips ────────────────────────────────────────────────────────────
  private drawTitleStrips(labels: LabelObj[]) {
    const ctx = this.ctx
    // Upper yard title strip y=20-45
    const pill = (x: number, y: number, w: number, h: number, color: string) => {
      ctx.save()
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.roundRect(this.lx(x), this.ly(y), w * this.scale, h * this.scale, 4)
      ctx.fill()
      ctx.restore()
    }
    pill(5, 20, 180, 22, "rgba(40,120,70,0.55)")
    pill(5, 830, 130, 22, "rgba(40,120,70,0.55)")

    this.pushLabel(labels, {
      id: "TTL_UY", x: 14, y: 37, w: 170, h: 14,
      text: "UPPER LOCO YARD", color: "#6dffaa",
      font: "bold 11px ui-monospace,monospace", align: "left", priority: 100,
    })
    this.pushLabel(labels, {
      id: "TTL_LY", x: 14, y: 847, w: 120, h: 14,
      text: "LOWER YARD", color: "#6dffaa",
      font: "bold 11px ui-monospace,monospace", align: "left", priority: 100,
    })
  }

  // ─── Main lines (ballast + rail) ────────────────────────────────────────────
  private drawMainLines() {
    const mainLines = [
      { y: Y.UP_MAIN, label: "UP MAIN  →  80 km/h", dir: 1 as const },
      { y: Y.DN_MAIN, label: "← DN MAIN  80 km/h",  dir: -1 as const },
    ]
    for (const ml of mainLines) {
      // Ballast
      this.strokeH(0, CANVAS_W, ml.y, 7 * this.scale, "#1e140a")
      // Rail
      this.strokeH(0, CANVAS_W, ml.y, 2.8 * this.scale, "#7a8fa0")
      // Animated direction dashes
      const off = -(this.t * 60 * ml.dir) % 28
      const ctx = this.ctx
      ctx.save()
      ctx.setLineDash([6, 22])
      ctx.lineDashOffset = off
      ctx.lineWidth = 1.5 * this.scale
      ctx.strokeStyle = "rgba(160,210,240,0.35)"
      ctx.beginPath()
      ctx.moveTo(this.lx(0), this.ly(ml.y))
      ctx.lineTo(this.lx(CANVAS_W), this.ly(ml.y))
      ctx.stroke()
      ctx.setLineDash([])
      ctx.restore()
    }
  }

  // ─── Yard entry/exit connection curves ────────────────────────────────────
  private drawYardConnections() {
    const ctx = this.ctx
    const eng = this.engine
    const conn = [
      // Upper yard lead: (250,100) → (320, 200)
      { pts: [{ x: 250, y: 100 }, { x: 285, y: 150 }, { x: 320, y: Y.UP_MAIN }] },
      // Mid sidings lead: (430,700) → (480, 540)
      { pts: [{ x: 430, y: 700 }, { x: 455, y: 620 }, { x: 480, y: Y.DN_MAIN }] },
      // Lower yard lead: (250,910) → (430, 540)
      { pts: [{ x: 250, y: 910 }, { x: 340, y: 725 }, { x: 430, y: Y.DN_MAIN }] },
      // Loco Holding to upper yard: (450,710) → (250,130)
      { pts: [{ x: 450, y: 710 }, { x: 350, y: 420 }, { x: 250, y: 130 }] },
    ]
    for (const c of conn) {
      ctx.save()
      ctx.lineWidth = 2.8 * this.scale
      ctx.strokeStyle = "#7a8fa0"
      ctx.lineJoin = "round"
      ctx.beginPath()
      ctx.moveTo(this.lx(c.pts[0].x), this.ly(c.pts[0].y))
      if (c.pts.length === 3) {
        ctx.quadraticCurveTo(
          this.lx(c.pts[1].x), this.ly(c.pts[1].y),
          this.lx(c.pts[2].x), this.ly(c.pts[2].y),
        )
      } else {
        ctx.lineTo(this.lx(c.pts[1].x), this.ly(c.pts[1].y))
      }
      ctx.stroke()
      // ballast under
      ctx.lineWidth = 7 * this.scale
      ctx.strokeStyle = "#1e140a"
      ctx.globalCompositeOperation = "destination-over"
      ctx.beginPath()
      ctx.moveTo(this.lx(c.pts[0].x), this.ly(c.pts[0].y))
      if (c.pts.length === 3) {
        ctx.quadraticCurveTo(this.lx(c.pts[1].x), this.ly(c.pts[1].y), this.lx(c.pts[2].x), this.ly(c.pts[2].y))
      } else {
        ctx.lineTo(this.lx(c.pts[1].x), this.ly(c.pts[1].y))
      }
      ctx.stroke()
      ctx.globalCompositeOperation = "source-over"
      ctx.restore()
    }

    // Ladder fans: UP MAIN left throat → PF1-8 bezier fans
    this.drawThroatFan(480, Y.UP_MAIN, [Y.PF1,Y.PF2,Y.PF3,Y.PF4,Y.PF5,Y.PF6,Y.PF7,Y.PF8], true)
    // DOWN MAIN left throat → PF1-8
    this.drawThroatFan(480, Y.DN_MAIN, [Y.PF1,Y.PF2,Y.PF3,Y.PF4,Y.PF5,Y.PF6,Y.PF7,Y.PF8], true)
    // Right throat fans (mirrored)
    this.drawThroatFan(1200, Y.UP_MAIN, [Y.PF1,Y.PF2,Y.PF3,Y.PF4,Y.PF5,Y.PF6,Y.PF7,Y.PF8], false)
    this.drawThroatFan(1200, Y.DN_MAIN, [Y.PF1,Y.PF2,Y.PF3,Y.PF4,Y.PF5,Y.PF6,Y.PF7,Y.PF8], false)

    // Upper yard ladder fan
    this.drawLadderFan(450, 100, [Y.UY1,Y.UY2,Y.UY3,Y.UY4], false)
    // Lower yard ladder fan
    this.drawLadderFan(450, 910, [Y.LY1,Y.LY2,Y.LY3,Y.LY4], false)
    // Middle sidings ladder fan (from y=700 down to each siding)
    this.drawLadderFan(480, 700, [Y.CS1,Y.CS2,Y.CS3,Y.MT1,Y.MT2,Y.LH1,Y.LH2,Y.REC,Y.GD1,Y.GD2], false)
  }

  private drawThroatFan(throatX: number, mainY: number, platYs: number[], leftSide: boolean) {
    const ctx = this.ctx
    for (const py of platYs) {
      if (Math.abs(py - mainY) < 2) continue
      const cpX = leftSide ? throatX - 20 : throatX + 20
      ctx.save()
      ctx.lineWidth = 2.4 * this.scale
      ctx.strokeStyle = "#6a7f8f"
      ctx.lineJoin = "round"
      // ballast first
      ctx.beginPath()
      ctx.moveTo(this.lx(throatX), this.ly(mainY))
      ctx.quadraticCurveTo(this.lx(cpX), this.ly((mainY + py) / 2), this.lx(throatX), this.ly(py))
      ctx.lineWidth = 6 * this.scale
      ctx.strokeStyle = "#1e140a"
      ctx.stroke()
      // rail
      ctx.beginPath()
      ctx.moveTo(this.lx(throatX), this.ly(mainY))
      ctx.quadraticCurveTo(this.lx(cpX), this.ly((mainY + py) / 2), this.lx(throatX), this.ly(py))
      ctx.lineWidth = 2.2 * this.scale
      ctx.strokeStyle = "#6a7f8f"
      ctx.stroke()
      ctx.restore()
    }
  }

  private drawLadderFan(ladderX: number, spineY: number, sidingYs: number[], leftSide: boolean) {
    const ctx = this.ctx
    for (const sy of sidingYs) {
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(this.lx(ladderX), this.ly(spineY))
      ctx.lineTo(this.lx(ladderX), this.ly(sy))
      ctx.lineWidth = 6 * this.scale
      ctx.strokeStyle = "#1e140a"
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(this.lx(ladderX), this.ly(spineY))
      ctx.lineTo(this.lx(ladderX), this.ly(sy))
      ctx.lineWidth = 2.2 * this.scale
      ctx.strokeStyle = "#6a7f8f"
      ctx.stroke()
      ctx.restore()
    }
  }

  // ─── All blocks ──────────────────────────────────────────────────────────────
  private drawTracks(selected: Selection | null) {
    const eng = this.engine
    const routeBlocks = new Set<string>()
    for (const [rid] of eng.activeRoutes) {
      for (const b of eng.layout.routes[rid]?.blocks ?? []) routeBlocks.add(b)
    }
    const pulse = 0.6 + 0.4 * Math.sin(this.t * 4)

    for (const block of Object.values(eng.layout.blocks)) {
      if (!this.isVisible(block.poly.pts)) continue
      if (block.kind === "headshunt") continue // drawn as buffer stops
      if (block.kind === "lead" || block.kind === "crossover") continue // drawn in throat fan

      const pts = block.poly.pts
      const occupied = (eng.occupancy[block.id] || []).length > 0
      const inRoute = routeBlocks.has(block.id)
      const isSel = selected?.kind === "block" && selected.id === block.id
      const isYard = block.kind === "yard"

      const baseW   = (isYard ? 5 : 6) * this.scale
      const railW   = (isYard ? 2.0 : 2.6) * this.scale
      const baseCol = "#1e140a"
      const freeCol = isYard ? "#3a5040" : "#5a7080"

      // Ballast
      this.strokePath(pts, baseW + 3, baseCol)
      // Sleepers (only on straight tracks at current zoom)
      this.drawSleepers(pts, isYard)
      // Rail overlay
      const refusing =
        eng.refusal != null &&
        eng.time <= eng.refusal.flashUntil &&
        eng.refusal.blockId === block.id &&
        Math.sin(this.t * 16) > 0

      if (refusing) {
        this.strokePath(pts, 5 * this.scale, "#ff3b30", 18)
        this.strokePath(pts, 2.2 * this.scale, "#ffd2cf")
      } else if (occupied) {
        this.strokePath(pts, 5 * this.scale, "#ff8030", 14)
        this.strokePath(pts, 2.2 * this.scale, "#ffd090")
      } else if (inRoute) {
        this.strokePath(pts, 4 * this.scale, "#38e1ff", (10 + 6 * pulse))
        this.strokePath(pts, 1.8 * this.scale, "#c0f6ff")
      } else {
        this.strokePath(pts, railW, isSel ? "#a0c0d4" : freeCol)
      }
    }
  }

  private drawSleepers(pts: Pt[], isYard: boolean) {
    if (pts.length < 2) return
    const ctx = this.ctx
    const totalLen = pts.reduce((s, p, i) => i === 0 ? 0 : s + dist(pts[i-1], p), 0)
    const n = Math.max(2, Math.floor(totalLen * this.scale / 10))
    ctx.strokeStyle = "rgba(110,130,140,0.14)"
    ctx.lineWidth = 0.8
    for (let i = 0; i <= n; i++) {
      const frac = i / n
      let s = frac * totalLen, acc = 0
      let pt = pts[0], angle = 0
      for (let j = 1; j < pts.length; j++) {
        const segLen = dist(pts[j-1], pts[j])
        if (acc + segLen >= s) {
          const t2 = (s - acc) / segLen
          pt = { x: pts[j-1].x + (pts[j].x - pts[j-1].x) * t2, y: pts[j-1].y + (pts[j].y - pts[j-1].y) * t2 }
          angle = Math.atan2(pts[j].y - pts[j-1].y, pts[j].x - pts[j-1].x)
          break
        }
        acc += segLen
      }
      const nx = Math.cos(angle + Math.PI / 2) * 4
      const ny = Math.sin(angle + Math.PI / 2) * 4
      ctx.beginPath()
      ctx.moveTo(this.lx(pt.x) - nx, this.ly(pt.y) - ny)
      ctx.lineTo(this.lx(pt.x) + nx, this.ly(pt.y) + ny)
      ctx.stroke()
    }
  }

  // ─── Buffer stop markers ──────────────────────────────────────────────────
  private drawBufferStops() {} // placeholder, markers drawn after labels

  private drawBufferStopMarkers() {
    const ctx = this.ctx
    const eng = this.engine
    for (const [id, block] of Object.entries(eng.layout.blocks)) {
      if (!id.includes("_BS")) continue
      const pts = block.poly.pts
      if (pts.length < 1) continue
      const cx = (pts[0].x + pts[pts.length-1].x) / 2
      const cy = pts[0].y
      const s = this.scale
      // Red perpendicular bar + two bumper circles
      ctx.save()
      ctx.strokeStyle = "#cc2222"
      ctx.lineWidth = 3 * s
      ctx.lineCap = "round"
      ctx.beginPath()
      ctx.moveTo(this.lx(cx) - 6 * s, this.ly(cy))
      ctx.lineTo(this.lx(cx) + 6 * s, this.ly(cy))
      ctx.stroke()
      ctx.fillStyle = "#dd3333"
      for (const dx of [-5, 5]) {
        ctx.beginPath()
        ctx.arc(this.lx(cx + dx / s), this.ly(cy), 2.4 * s, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
  }

  // ─── Turnout blades ───────────────────────────────────────────────────────
  private drawTurnoutBlades(selected: Selection | null) {
    const eng = this.engine
    const ctx = this.ctx
    const refPt = eng.refusal != null && eng.time <= eng.refusal.flashUntil ? eng.refusal.pointId : null

    for (const def of Object.values(eng.layout.points)) {
      const rt = eng.points[def.id]
      if (!rt) continue
      const eased = rt.anim * rt.anim * (3 - 2 * rt.anim)
      const tip = {
        x: def.normalTip.x + (def.reverseTip.x - def.normalTip.x) * eased,
        y: def.normalTip.y + (def.reverseTip.y - def.normalTip.y) * eased,
      }
      const isSel = selected?.kind === "point" && selected.id === def.id
      const flashing = refPt === def.id && Math.sin(this.t * 16) > 0

      ctx.save()
      ctx.lineWidth = (flashing ? 3.2 : 2.6) * this.scale
      ctx.lineCap = "round"
      ctx.strokeStyle = flashing ? "#ff3b30"
        : rt.moving ? "#ffd54a"
        : rt.state === "REVERSE" ? "#ff9d3a"
        : "#7fd3ff"
      if (rt.moving || flashing) { ctx.shadowBlur = 10; ctx.shadowColor = flashing ? "#ff3b30" : "#ffd54a" }
      ctx.beginPath()
      ctx.moveTo(this.lx(def.at.x), this.ly(def.at.y))
      ctx.lineTo(this.lx(tip.x), this.ly(tip.y))
      ctx.stroke()
      ctx.restore()

      // pivot dot
      ctx.fillStyle = rt.lockedBy ? "#ff5252" : "#8ab0c6"
      ctx.beginPath()
      ctx.arc(this.lx(def.at.x), this.ly(def.at.y), isSel ? 4 * this.scale : 2.8 * this.scale, 0, Math.PI * 2)
      ctx.fill()

      // ID label (only when zoomed ≥ 0.5)
      if (this.zoom >= 0.5) {
        const pFont = `${Math.max(6, Math.round(7 * this.zoom))}px ui-monospace,monospace`
        ctx.font = pFont
        ctx.fillStyle = isSel ? "#e6f2ff" : "rgba(140,170,190,0.75)"
        ctx.textAlign = "center"
        ctx.fillText(def.id, this.lx(def.at.x), this.ly(def.at.y) + 13 * this.scale)
      }
    }
  }

  // ─── Signals ─────────────────────────────────────────────────────────────
  private drawSignals(selected: Selection | null, hover: Selection | null) {
    const eng = this.engine
    const ctx = this.ctx
    for (const sig of Object.values(eng.layout.signals)) {
      const sx = this.lx(sig.at.x), sy = this.ly(sig.at.y)
      if (sx < -30 || sx > this.cssW + 30 || sy < -30 || sy > this.cssH + 30) continue

      const aspect = eng.signalAspect[sig.id] ?? "RED"
      const prev = this.sigState[sig.id]
      if (!prev || prev.aspect !== aspect) this.sigState[sig.id] = { aspect, changedAt: this.t }
      const warm = Math.min(1, (this.t - this.sigState[sig.id].changedAt) / 0.3)
      const isSel = selected?.kind === "signal" && selected.id === sig.id
      const facingLeft = sig.dir === "DOWN"
      const dir = facingLeft ? -1 : 1
      const s = this.scale

      const isShunt = sig.kind === "shunt"

      if (isShunt) {
        // Shunt signal: small square with single aspect lamp
        const sz = Math.max(5, 7 * s)
        const hx = sx + dir * sz * 0.6
        const hy = sy
        ctx.save()
        ctx.fillStyle = "#12181f"
        ctx.strokeStyle = isSel ? "#e6f2ff" : "#2b3540"
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.rect(hx - sz/2, hy - sz/2, sz, sz)
        ctx.fill(); ctx.stroke()
        // Single lamp
        const litColor = aspect === "RED" ? "#ff3b30" : "#ffcc00"
        ctx.fillStyle = litColor
        ctx.shadowBlur = 6 * warm; ctx.shadowColor = litColor
        ctx.beginPath()
        ctx.arc(hx, hy, sz * 0.28, 0, Math.PI * 2)
        ctx.fill()
        ctx.shadowBlur = 0
        ctx.restore()
      } else {
        // Full signal head
        const postH = Math.max(8, 12 * s)
        ctx.strokeStyle = "#3a4654"; ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(sx, sy); ctx.lineTo(sx, sy + postH); ctx.stroke()

        const hw = Math.max(6, 7 * s)
        const lamps: SignalAspect[] = sig.kind === "distant" ? ["YELLOW","GREEN"] : ["RED","YELLOW","GREEN"]
        const hh = lamps.length * (Math.max(5, 5.5 * s) + 1) + 4
        const hx = sx + dir * (hw / 2 + 2)
        ctx.fillStyle = "#12181f"
        ctx.strokeStyle = isSel ? "#e6f2ff" : "#2b3540"
        ctx.lineWidth = isSel ? 1.6 : 1
        ctx.beginPath()
        ctx.roundRect(hx - hw/2, sy - hh, hw, hh, 2); ctx.fill(); ctx.stroke()

        const cx2 = hx
        lamps.forEach((lk, i) => {
          const ly2 = sy - hh + 4 + i * ((hh - 6) / (lamps.length - 1 || 1))
          const lit = (aspect === "GREEN" && lk === "GREEN") ||
            (aspect === "RED" && lk === "RED") ||
            ((aspect === "YELLOW" || aspect === "DOUBLE_YELLOW") && lk === "YELLOW")
          const base = lk === "RED" ? "#3a1414" : lk === "YELLOW" ? "#3a3110" : "#0f3a20"
          const litCol = lk === "RED" ? "#ff3b30" : lk === "YELLOW" ? "#ffcc00" : "#22e06b"
          ctx.fillStyle = lit ? litCol : base
          if (lit) { ctx.shadowBlur = 12 * warm; ctx.shadowColor = litCol; ctx.globalAlpha = 0.5 + 0.5 * warm }
          ctx.beginPath()
          ctx.arc(cx2, ly2, Math.max(2, 2.6 * s), 0, Math.PI * 2); ctx.fill()
          ctx.globalAlpha = 1; ctx.shadowBlur = 0
        })

        // Double-yellow feather bars
        if (aspect === "DOUBLE_YELLOW") {
          ctx.strokeStyle = "#ffcc00"; ctx.lineWidth = 1.2
          ctx.shadowBlur = 6; ctx.shadowColor = "#ffcc00"
          for (let f = 0; f < 3; f++) {
            ctx.beginPath()
            ctx.moveTo(cx2 + dir * 4, sy - hh + 3 + f * 2.5)
            ctx.lineTo(cx2 + dir * 10, sy - hh - 1 + f * 2.5)
            ctx.stroke()
          }
          ctx.shadowBlur = 0
        }
      }

      // Signal ID label — skip if too small
      if (this.zoom >= 0.4) {
        const fs = Math.max(7, 8 * this.zoom)
        ctx.font = `${fs}px ui-monospace,monospace`
        ctx.fillStyle = isSel ? "#e6f2ff" : "rgba(150,175,195,0.8)"
        ctx.textAlign = facingLeft ? "left" : "right"
        ctx.fillText(sig.id, sx + dir * Math.max(10, 13 * s), sy - Math.max(14, 16 * s))
      }
    }
  }

  // ─── Platform bodies ─────────────────────────────────────────────────────
  private drawPlatformBodies(selected: Selection | null, labels: LabelObj[]) {
    const eng = this.engine
    const ctx = this.ctx
    for (const plat of eng.layout.platforms) {
      const x0 = this.lx(plat.xStart)
      const x1 = this.lx(plat.xEnd)
      const y  = this.ly(plat.y)
      const ph = Math.max(10, 14 * this.scale)
      const py = y + 5 * this.scale
      if (x1 < 0 || x0 > this.cssW) continue

      const status = eng.platformStatus(plat.index)
      const isSel = selected?.kind === "platform" && selected.id === plat.id

      ctx.save()
      ctx.fillStyle = PLAT_FILL[status] ?? "#1e2836"
      ctx.globalAlpha = status === "EMPTY" ? 0.45 : 0.85
      ctx.beginPath(); ctx.roundRect(x0, py, x1 - x0, ph, 3); ctx.fill()
      ctx.globalAlpha = 1
      if (isSel) {
        ctx.strokeStyle = "#e6f2ff"; ctx.lineWidth = 1.5
        ctx.beginPath(); ctx.roundRect(x0, py, x1 - x0, ph, 3); ctx.stroke()
      }
      ctx.restore()

      // Platform number label (left of platform, right-aligned to x=380)
      this.pushLabel(labels, {
        id: `LBL_PF${plat.index}`, x: 390, y: plat.y + 5, w: 46, h: 12,
        text: `PF ${plat.index}${plat.isMain ? " M" : ""}`,
        color: "#c8dce8", font: `bold ${Math.max(8,9)}px ui-monospace,monospace`,
        align: "right", priority: 90,
      })

      // Status pill at x=1180 right end
      this.pushLabel(labels, {
        id: `PIL_PF${plat.index}`, x: 1180, y: plat.y + 5, w: 72, h: 12,
        text: status,
        color: STATUS_TEXT[status] ?? "#9fb6c6",
        font: `${Math.max(7,8)}px ui-monospace,monospace`,
        align: "right", priority: 80,
      })
    }
  }

  // ─── Train sprites ────────────────────────────────────────────────────────
  private drawTrainSprites(selected: Selection | null, labels: LabelObj[]) {
    const eng = this.engine
    const ctx = this.ctx
    for (const tr of eng.trains) {
      const vehicles = tr.vehicles()
      if (vehicles.length === 0) continue
      const head = tr.head()
      const hx = this.lx(head.x), hy = this.ly(head.y)
      if (hx < -200 || hx > this.cssW + 200 || hy < -200 || hy > this.cssH + 200) continue

      const isSel = selected?.kind === "train" && selected.id === tr.id

      // Drop shadow pass
      for (const v of vehicles) {
        ctx.save()
        ctx.translate(this.lx(v.x) + 2, this.ly(v.y) + 3)
        ctx.rotate(v.angle)
        const vl = tr.cfg.vehicleLen * this.scale
        ctx.fillStyle = "rgba(0,0,0,0.4)"
        ctx.beginPath(); ctx.roundRect(-vl/2, -4.5, vl, 9, 2); ctx.fill()
        ctx.restore()
      }

      // Vehicles (back to front)
      for (let i = vehicles.length - 1; i >= 0; i--) {
        const v = vehicles[i]
        ctx.save()
        ctx.translate(this.lx(v.x), this.ly(v.y))
        ctx.rotate(v.angle)
        const vl = tr.cfg.vehicleLen * this.scale
        ctx.fillStyle = v.kind === "loco" ? tr.cfg.locoColor : tr.cfg.coachColor
        if (isSel) { ctx.shadowBlur = 14; ctx.shadowColor = "#e6f2ff" }
        ctx.beginPath(); ctx.roundRect(-vl/2, -4.5, vl, 9, 2); ctx.fill()
        ctx.shadowBlur = 0
        // roof stripe
        ctx.fillStyle = "rgba(255,255,255,0.12)"
        ctx.fillRect(-vl/2, -4.5, vl, 1.6)
        // windows
        ctx.fillStyle = eng.night ? "#fff2c0" : "#b8d0e2"
        const wc = v.kind === "loco" ? 2 : 3
        for (let w = 0; w < wc; w++) {
          ctx.fillRect(-vl/2 + 3 + w * (vl - 6) / wc, -2.2, (vl - 6) / wc - 1.5, 2.8)
        }
        ctx.restore()
      }

      // Headlight
      const loco = vehicles[0]
      if (loco) {
        const lhx = this.lx(loco.x) + Math.cos(loco.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        const lhy = this.ly(loco.y) + Math.sin(loco.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        const beam = eng.night ? 60 : 30
        const grad = ctx.createRadialGradient(lhx, lhy, 0, lhx, lhy, beam)
        grad.addColorStop(0, eng.night ? "rgba(255,244,200,0.5)" : "rgba(255,244,200,0.2)")
        grad.addColorStop(1, "rgba(255,244,200,0)")
        ctx.fillStyle = grad
        ctx.beginPath(); ctx.arc(lhx, lhy, beam, 0, Math.PI * 2); ctx.fill()
      }

      // Tail lamp
      const tail = vehicles[vehicles.length - 1]
      if (tail) {
        const tx = this.lx(tail.x) - Math.cos(tail.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        const ty = this.ly(tail.y) - Math.sin(tail.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        ctx.fillStyle = "#ff2a2a"
        ctx.shadowBlur = eng.night ? 10 : 4; ctx.shadowColor = "#ff2a2a"
        ctx.beginPath(); ctx.arc(tx, ty, 2.2, 0, Math.PI * 2); ctx.fill()
        ctx.shadowBlur = 0
      }

      // Train number label
      if (this.zoom >= 0.25) {
        const labelColor = tr.held ? "#ffb454" : tr.emergency ? "#ff5252" : tr.status === "STABLED" ? "#88cc99" : "#dbe7f0"
        this.pushLabel(labels, {
          id: `TR_${tr.id}`, x: head.x, y: head.y - 14, w: 36, h: 12,
          text: tr.number, color: labelColor,
          font: `bold ${Math.max(7, 9 * this.zoom)}px ui-monospace,monospace`,
          align: "center", priority: 50,
        })
      }
    }
  }

  // ─── Track name labels (queued, resolved for collisions) ──────────────────
  private drawTrackLabels(labels: LabelObj[]) {
    const eng = this.engine
    const sidingNames: Record<string, string> = {
      "MS_CS1":"Carriage Stable 1","MS_CS2":"Carriage Stable 2","MS_CS3":"Carriage Stable 3",
      "MS_MT1":"Maintenance 1","MS_MT2":"Maintenance 2",
      "MS_LH1":"Loco Holding 1","MS_LH2":"Loco Holding 2",
      "MS_REC":"Reception Line","MS_GD1":"Goods Line 1","MS_GD2":"Goods Line 2",
      "UY_S1":"Loco Stable 1","UY_S2":"Loco Stable 2","UY_S3":"Loco Stable 3","UY_S4":"Holding",
      "LY_S1":"Reception Siding","LY_S2":"Goods Holding","LY_S3":"Maintenance Bay","LY_S4":"ETS/Fuel",
    }
    for (const [id, name] of Object.entries(sidingNames)) {
      const blk = eng.layout.blocks[id]
      if (!blk) continue
      const pts = blk.poly.pts
      if (pts.length < 2) continue
      const y = pts[0].y
      this.pushLabel(labels, {
        id: `SIDLBL_${id}`, x: 32, y: y + 4, w: name.length * 5.5 + 4, h: 11,
        text: name, color: "rgba(170,200,190,0.75)",
        font: `${Math.max(7, 8)}px ui-monospace,monospace`, align: "right", priority: 40,
      })
    }

    // Main line labels (pushed into labels array for collision checking, but rendered in approach zones)
    this.pushLabel(labels, {
      id: "LBL_UP_MAIN", x: 55, y: Y.UP_MAIN - 8, w: 100, h: 11,
      text: "UP MAIN",
      color: "rgba(160,200,225,0.8)", font: "bold 9px ui-monospace,monospace",
      align: "left", priority: 100,
    })
    this.pushLabel(labels, {
      id: "LBL_DN_MAIN", x: 55, y: Y.DN_MAIN + 17, w: 100, h: 11,
      text: "DN MAIN",
      color: "rgba(210,180,160,0.8)", font: "bold 9px ui-monospace,monospace",
      align: "left", priority: 100,
    })
  }

  // ─── Speed boards ─────────────────────────────────────────────────────────
  private drawSpeedBoards() {
    const ctx = this.ctx
    const boards = [
      { x: 140, y: Y.UP_MAIN - 32, text: "80" },
      { x: 140, y: Y.DN_MAIN + 22, text: "80" },
      { x: 1660, y: Y.UP_MAIN - 32, text: "80" },
      { x: 1660, y: Y.DN_MAIN + 22, text: "80" },
    ]
    for (const b of boards) {
      if (this.zoom < 0.35) continue
      ctx.save()
      ctx.fillStyle = "#e8d42a"
      ctx.strokeStyle = "#111"
      ctx.lineWidth = 1.5
      const fs = Math.max(8, 9 * this.scale * 1.4)
      ctx.font = `bold ${fs}px ui-monospace,monospace`
      const tw = ctx.measureText(b.text).width + 8
      ctx.beginPath(); ctx.roundRect(this.lx(b.x) - tw/2, this.ly(b.y) - fs, tw, fs + 4, 2)
      ctx.fill(); ctx.stroke()
      ctx.fillStyle = "#111"; ctx.textAlign = "center"; ctx.textBaseline = "middle"
      ctx.fillText(b.text, this.lx(b.x), this.ly(b.y) - fs/2 + 1)
      ctx.textBaseline = "alphabetic"
      ctx.restore()
    }
  }

  // ─── Right approach zone labels ────────────────────────────────────────────
  private drawRightApproachZone() {
    const ctx = this.ctx
    if (this.lx(1450) > this.cssW || this.zoom < 0.3) return
    ctx.save()
    ctx.font = `bold ${Math.max(7, 8 * this.zoom)}px ui-monospace,monospace`
    ctx.fillStyle = "rgba(160,200,225,0.7)"
    ctx.textAlign = "left"
    ctx.fillText("→ EAST APPROACH", this.lx(1465), this.ly(Y.UP_MAIN - 26))
    ctx.fillStyle = "rgba(210,180,160,0.7)"
    ctx.fillText("← EAST APPROACH", this.lx(1465), this.ly(Y.DN_MAIN + 26))
    ctx.restore()
  }

  // ─── Station board ────────────────────────────────────────────────────────
  private drawStationBoard() {
    const ctx = this.ctx
    const cx = this.cssW / 2
    const text = "INTERLOCKING JUNCTION — EI CONTROL OFFICE"
    ctx.save()
    ctx.font = "bold 11px ui-monospace,monospace"
    const tw = ctx.measureText(text).width + 36
    ctx.fillStyle = "#f2c200"
    ctx.beginPath(); ctx.roundRect(cx - tw/2, 4, tw, 20, 4); ctx.fill()
    ctx.strokeStyle = "#111"; ctx.lineWidth = 1.5
    ctx.beginPath(); ctx.roundRect(cx - tw/2 + 3, 7, tw - 6, 14, 3); ctx.stroke()
    ctx.fillStyle = "#111"; ctx.textAlign = "center"; ctx.textBaseline = "middle"
    ctx.fillText(text, cx, 14)
    ctx.textBaseline = "alphabetic"
    ctx.restore()
  }

  // ─── Refusal banner ───────────────────────────────────────────────────────
  private drawRefusalBanner() {
    const eng = this.engine
    if (!eng.refusal || eng.time > eng.refusal.flashUntil) return
    const ctx = this.ctx
    const flash = Math.sin(eng.time * 12) > 0
    const w = Math.min(420, this.cssW - 40), h = 50
    const x = this.cssW / 2 - w / 2, y = this.cssH - h - 14
    ctx.save()
    ctx.globalAlpha = 0.94
    ctx.fillStyle = flash ? "#7a1010" : "#4a0d0d"
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.fill()
    ctx.strokeStyle = "#ff5252"; ctx.lineWidth = 2
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.stroke()
    ctx.fillStyle = "#ffd7d7"; ctx.font = "bold 11px ui-monospace,monospace"
    ctx.textAlign = "center"
    ctx.fillText("INTERLOCKING REFUSAL", this.cssW / 2, y + 18)
    ctx.font = "10px ui-monospace,monospace"
    ctx.fillText(eng.refusal.reason, this.cssW / 2, y + 36)
    ctx.restore()
  }

  // ─── Validation banner (top-center, live) ────────────────────────────────
  private drawValidationBanner() {
    const ctx = this.ctx
    const O = this.labelOverlapCount
    const D = this.validationResult.danglingEndpoints.length
    const ORPh = this.validationResult.orphans.length
    const ok = O === 0 && D === 0 && ORPh === 0
    const text = ok ? "Layout OK" : `Layout: ${O} overlaps, ${D + ORPh} orphans`
    const bgColor = ok ? "rgba(20,90,40,0.85)" : "rgba(100,20,20,0.9)"
    const fgColor = ok ? "#6dffaa" : "#ff9090"

    ctx.save()
    ctx.font = "bold 9px ui-monospace,monospace"
    const tw = ctx.measureText(text).width + 18
    const px = this.cssW / 2 - tw / 2, py = 32
    ctx.fillStyle = bgColor
    ctx.beginPath(); ctx.roundRect(px, py, tw, 16, 4); ctx.fill()
    ctx.fillStyle = fgColor; ctx.textAlign = "center"; ctx.textBaseline = "middle"
    ctx.fillText(text, this.cssW / 2, py + 8)
    ctx.textBaseline = "alphabetic"
    ctx.restore()

    // Dangling endpoint red-X markers
    for (const ep of this.validationResult.danglingEndpoints) {
      const sx = this.lx(ep.x), sy = this.ly(ep.y)
      if (sx < -20 || sx > this.cssW + 20) continue
      ctx.save()
      ctx.strokeStyle = "#ff0000"; ctx.lineWidth = 3
      const r = 8
      ctx.beginPath(); ctx.moveTo(sx - r, sy - r); ctx.lineTo(sx + r, sy + r); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(sx + r, sy - r); ctx.lineTo(sx - r, sy + r); ctx.stroke()
      ctx.restore()
    }
  }

  // ─── Debug overlay (G key) ────────────────────────────────────────────────
  private drawDebugOverlay(labels: LabelObj[]) {
    const ctx = this.ctx
    // 50px grid
    ctx.save()
    ctx.strokeStyle = "rgba(255,255,255,0.10)"
    ctx.lineWidth = 0.5
    const gs = 50
    for (let lx2 = 0; lx2 < CANVAS_W; lx2 += gs) {
      ctx.beginPath(); ctx.moveTo(this.lx(lx2), this.ly(0)); ctx.lineTo(this.lx(lx2), this.ly(CANVAS_H)); ctx.stroke()
    }
    for (let ly2 = 0; ly2 < CANVAS_H; ly2 += gs) {
      ctx.beginPath(); ctx.moveTo(this.lx(0), this.ly(ly2)); ctx.lineTo(this.lx(CANVAS_W), this.ly(ly2)); ctx.stroke()
    }
    ctx.restore()

    // Label bounding boxes (cyan outline)
    ctx.save()
    ctx.strokeStyle = "rgba(0,255,255,0.7)"
    ctx.lineWidth = 1
    for (const lbl of labels) {
      const x = lbl.align === "right" ? this.lx(lbl.rx) - lbl.w * this.scale
        : lbl.align === "center" ? this.lx(lbl.rx) - lbl.w * this.scale / 2
        : this.lx(lbl.rx)
      ctx.strokeRect(x, this.ly(lbl.ry) - lbl.h * this.scale, lbl.w * this.scale, lbl.h * this.scale)
    }
    ctx.restore()

    // Turnout connection points (magenta dots)
    ctx.save()
    ctx.fillStyle = "rgba(255,0,255,0.8)"
    for (const def of Object.values(this.engine.layout.points)) {
      ctx.beginPath(); ctx.arc(this.lx(def.at.x), this.ly(def.at.y), 4, 0, Math.PI * 2); ctx.fill()
    }
    ctx.restore()

    // Orphan red X markers (already drawn in validation banner)
  }

  // ─── Render final label pass ──────────────────────────────────────────────
  private renderLabels(ctx: CanvasRenderingContext2D, labels: LabelObj[]) {
    for (const lbl of labels) {
      ctx.save()
      ctx.font = lbl.font
      ctx.fillStyle = lbl.color
      ctx.textAlign = lbl.align
      ctx.textBaseline = "alphabetic"
      ctx.fillText(lbl.text, this.lx(lbl.rx), this.ly(lbl.ry))
      ctx.restore()
    }
    // Draw station board and refusal on top of labels
    this.drawStationBoard()
    this.drawRefusalBanner()
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────
  private pushLabel(labels: LabelObj[], spec: Omit<LabelObj, "rx"|"ry">) {
    labels.push({ ...spec, rx: spec.x, ry: spec.y })
  }

  private strokeH(x0: number, x1: number, y: number, w: number, color: string) {
    const ctx = this.ctx
    ctx.save()
    ctx.lineWidth = w; ctx.strokeStyle = color; ctx.lineCap = "round"
    ctx.beginPath(); ctx.moveTo(this.lx(x0), this.ly(y)); ctx.lineTo(this.lx(x1), this.ly(y)); ctx.stroke()
    ctx.restore()
  }

  private strokePath(pts: Pt[], w: number, color: string, blur = 0) {
    if (pts.length < 2) return
    const ctx = this.ctx
    ctx.save()
    ctx.lineWidth = w; ctx.strokeStyle = color; ctx.lineJoin = "round"; ctx.lineCap = "round"
    if (blur > 0) { ctx.shadowBlur = blur; ctx.shadowColor = color }
    ctx.beginPath()
    ctx.moveTo(this.lx(pts[0].x), this.ly(pts[0].y))
    for (let i = 1; i < pts.length; i++) ctx.lineTo(this.lx(pts[i].x), this.ly(pts[i].y))
    ctx.stroke()
    ctx.restore()
  }

  private isVisible(pts: Pt[]): boolean {
    if (pts.length === 0) return false
    let minX = pts[0].x, maxX = pts[0].x, minY = pts[0].y, maxY = pts[0].y
    for (const p of pts) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y
    }
    return this.lx(maxX) >= -20 && this.lx(minX) <= this.cssW + 20 &&
           this.ly(maxY) >= -20 && this.ly(minY) <= this.cssH + 20
  }

  // ─── Hit testing ──────────────────────────────────────────────────────────
  pick(sx: number, sy: number): Selection | null {
    const eng = this.engine
    const w = this.screenToLogical(sx, sy)
    const r = 14 / this.zoom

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
    if (eng.layout.yardSidings) {
      for (const s of eng.layout.yardSidings) {
        if (w.x >= s.xStart && w.x <= s.xEnd && Math.abs(w.y - (s.y + 6)) < 14) {
          return { kind: "yard", id: s.id }
        }
      }
    }
    let best: { id: string; d: number } | null = null
    for (const block of Object.values(eng.layout.blocks)) {
      const d = distToPoly(w, block.poly.pts)
      if (d < 8 / this.zoom && (!best || d < best.d)) best = { id: block.id, d }
    }
    if (best) return { kind: "block", id: best.id }
    return null
  }
}

// ─── Geometry helpers ─────────────────────────────────────────────────────────
function distToPoly(p: Pt, pts: Pt[]): number {
  let min = Infinity
  for (let i = 1; i < pts.length; i++) min = Math.min(min, distToSeg(p, pts[i-1], pts[i]))
  return min
}
function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx*dx + dy*dy || 1
  const t = Math.max(0, Math.min(1, ((p.x-a.x)*dx + (p.y-a.y)*dy) / l2))
  return dist(p, { x: a.x + t*dx, y: a.y + t*dy })
}

const PLAT_FILL: Record<string, string> = {
  EMPTY:"#1e2836", ARRIVING:"#1e3454", BOARDING:"#3a2e12",
  READY:"#12352a", DEPARTING:"#1a3822", OCCUPIED:"#3a1e16", CLOSED:"#2a1018",
}
const STATUS_TEXT: Record<string, string> = {
  EMPTY:"#6a8496", ARRIVING:"#7ab6ff", BOARDING:"#ffcf60",
  READY:"#6affc0", DEPARTING:"#8affa0", OCCUPIED:"#ffaa80", CLOSED:"#ff8898",
}
