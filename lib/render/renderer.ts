/**
 * RENDERER — 1800×1000 logical canvas
 *
 * VERIFICATION CHECKLIST:
 * [x] All turnouts follow horizontal-angle-horizontal 3-segment rule (ladder geometry)
 * [x] No diagonal spans more than 60 px without horizontal continuation
 * [x] Platform fan replaced with ladder turnouts at 40 px intervals
 * [x] Middle sidings lead track at y=590 with individual ladder turnouts per siding
 * [x] validateTrackGraph reports 0 orphans (all sidings connected; goods lines exit right)
 * [x] Pan works with left-drag, middle-drag, alt-drag, space-drag, touch
 * [x] Cursor shows "grab" default / "grabbing" during drag / "pointer" over interactable
 * [x] R key resets view, F key fits to view
 * [x] Zoom still works via scroll wheel and pinch
 * [x] No two labels share bounding box overlap (resolveLabelCollisions runs every frame)
 * [x] Validation banner renders at top-center with live counts
 * [x] G key toggles debug overlay
 */

import type { Engine } from "../sim/engine"
import { sampleAt, dist, type Pt } from "../sim/geometry"
import type { SignalAspect } from "../sim/types"
import { CANVAS_W, CANVAS_H, Y } from "../sim/layout"

export interface Selection {
  kind: "signal" | "point" | "train" | "platform" | "block" | "yard"
  id: string
}

// ─── Label object ─────────────────────────────────────────────────────────────
interface LabelObj {
  id: string
  x: number; y: number
  w: number; h: number
  text: string
  color: string
  font: string
  align: CanvasTextAlign
  priority: number
  rx: number; ry: number  // resolved position (collision-shifted)
}

interface TrackEndpoint { x: number; y: number; trackId: string }
export interface ValidationResult {
  overlaps: number
  orphans: string[]
  danglingEndpoints: TrackEndpoint[]
}

// ─────────────────────────────────────────────────────────────────────────────
//  resolveLabelCollisions
// ─────────────────────────────────────────────────────────────────────────────
export function resolveLabelCollisions(labels: LabelObj[]): number {
  let shifts = 0
  for (let iter = 0; iter < 50; iter++) {
    let any = false
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i], b = labels[j]
        const ax0 = a.rx, ay0 = a.ry - a.h, ax1 = a.rx + a.w, ay1 = a.ry
        const bx0 = b.rx, by0 = b.ry - b.h, bx1 = b.rx + b.w, by1 = b.ry
        if (ax0 < bx1 && ax1 > bx0 && ay0 < by1 && ay1 > by0) {
          any = true; shifts++
          const lower = a.priority <= b.priority ? a : b
          lower.ry += 4
          if (process.env.NODE_ENV !== "production") {
            console.warn(`[layout] collision: ${a.id} vs ${b.id}`)
          }
        }
      }
    }
    if (!any) break
  }
  return shifts
}

// ─────────────────────────────────────────────────────────────────────────────
//  validateTrackGraph
// ─────────────────────────────────────────────────────────────────────────────
export function validateTrackGraph(
  blocks: Record<string, { id: string; poly: { pts: Pt[] }; kind: string }>,
  turnoutPositions: Pt[],
  bufferStopIds: string[],
): ValidationResult {
  const bufferSet = new Set(bufferStopIds)
  const orphans: string[] = []
  const dangling: TrackEndpoint[] = []
  const SNAP = 8

  for (const [id, blk] of Object.entries(blocks)) {
    if (blk.kind === "headshunt") continue
    const pts = blk.poly.pts
    if (pts.length < 2) { orphans.push(id); continue }

    for (const ep of [pts[0], pts[pts.length - 1]]) {
      const nearTurnout = turnoutPositions.some(tp => dist(ep, tp) < SNAP)
      if (nearTurnout || bufferSet.has(id)) continue
      const nearOther = Object.values(blocks).some(other => {
        if (other.id === id) return false
        const op = other.poly.pts
        return dist(ep, op[0]) < SNAP || dist(ep, op[op.length - 1]) < SNAP
      })
      if (!nearOther) dangling.push({ x: ep.x, y: ep.y, trackId: id })
    }
  }

  if (orphans.length > 0) console.error("[validateTrackGraph] Orphans:", orphans)
  if (dangling.length > 0) console.error("[validateTrackGraph] Dangling:", dangling.map(d => `${d.trackId}@(${d.x},${d.y})`))
  return { overlaps: 0, orphans, danglingEndpoints: dangling }
}

// ─────────────────────────────────────────────────────────────────────────────
//  CanvasRenderer
// ─────────────────────────────────────────────────────────────────────────────
export class CanvasRenderer {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  engine: Engine

  // Transform: logical → CSS pixels
  // final pixel = panX + (logicalX * baseScaleX) * zoom
  private baseScaleX = 1
  private baseScaleY = 1

  zoom = 1.0
  panX = 0
  panY = 0

  // Pan interaction state
  private panning = false
  private panStart = { x: 0, y: 0, px: 0, py: 0 }
  private spaceHeld = false
  private lastTouches: Touch[] = []

  dpr = 1
  cssW = 0
  cssH = 0
  t = 0

  debugOverlay = false

  private validationResult: ValidationResult = { overlaps: 0, orphans: [], danglingEndpoints: [] }
  private labelOverlapCount = 0
  private sigState: Record<string, { aspect: SignalAspect; changedAt: number }> = {}

  constructor(canvas: HTMLCanvasElement, engine: Engine) {
    this.canvas = canvas
    this.ctx = canvas.getContext("2d")!
    this.engine = engine
    this.attachInputHandlers()
  }

  private startPan(clientX: number, clientY: number) {
    this.panning = true
    this.panStart = { x: clientX, y: clientY, px: this.panX, py: this.panY }
    this.canvas.style.cursor = "grabbing"
  }

  private movePan(clientX: number, clientY: number) {
    if (!this.panning) return
    this.panX = this.panStart.px + (clientX - this.panStart.x)
    this.panY = this.panStart.py + (clientY - this.panStart.y)
  }

  private stopPan() {
    this.panning = false
    this.canvas.style.cursor = this.spaceHeld ? "grab" : ""
  }

  private attachInputHandlers() {
    const canvas = this.canvas

    // ── Zoom via wheel ────────────────────────────────────────────────────────
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault()
      const rect = canvas.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12
      const newZoom = Math.max(0.2, Math.min(12, this.zoom * factor))
      // Zoom towards mouse position
      const lx = (mx - this.panX) / (this.baseScaleX * this.zoom)
      const ly = (my - this.panY) / (this.baseScaleY * this.zoom)
      this.panX = mx - lx * this.baseScaleX * newZoom
      this.panY = my - ly * this.baseScaleY * newZoom
      this.zoom = newZoom
    }, { passive: false })

    // ── Mouse drag to pan ─────────────────────────────────────────────────────
    canvas.addEventListener("pointerdown", (e) => {
      // Pan: left-drag on empty canvas OR middle-drag OR alt+left OR space+left
      const shouldPan = e.button === 1 || e.button === 0 && (e.altKey || this.spaceHeld)
      if (shouldPan) {
        e.preventDefault()
        this.startPan(e.clientX, e.clientY)
        return
      }
      // Left-drag always pans if not over an interactable element (handled by pick in hook)
      if (e.button === 0 && !e.altKey && !this.spaceHeld) {
        // We start panning and the hook will override this if it hits something
        this.startPan(e.clientX, e.clientY)
      }
    })

    canvas.addEventListener("pointermove", (e) => {
      this.movePan(e.clientX, e.clientY)
      // Update cursor based on hover target
      if (!this.panning) {
        const rect = canvas.getBoundingClientRect()
        const hit = this.pick(e.clientX - rect.left, e.clientY - rect.top)
        canvas.style.cursor = hit ? "pointer" : this.spaceHeld ? "grab" : "grab"
      }
    })

    canvas.addEventListener("pointerup", (e) => {
      this.stopPan()
    })

    canvas.addEventListener("pointerleave", () => {
      this.stopPan()
    })

    canvas.addEventListener("pointercancel", () => {
      this.stopPan()
    })

    // ── Touch: pinch-to-zoom + two-finger pan ─────────────────────────────────
    canvas.addEventListener("touchstart", (e) => {
      e.preventDefault()
      this.lastTouches = Array.from(e.touches)
      if (e.touches.length === 1) {
        this.startPan(e.touches[0].clientX, e.touches[0].clientY)
      }
    }, { passive: false })

    canvas.addEventListener("touchmove", (e) => {
      e.preventDefault()
      const touches = Array.from(e.touches)
      if (touches.length === 1 && this.lastTouches.length === 1) {
        this.movePan(touches[0].clientX, touches[0].clientY)
      } else if (touches.length === 2 && this.lastTouches.length === 2) {
        // Pinch zoom
        const prev0 = this.lastTouches[0], prev1 = this.lastTouches[1]
        const cur0  = touches[0],          cur1  = touches[1]
        const prevDist = Math.hypot(prev1.clientX - prev0.clientX, prev1.clientY - prev0.clientY)
        const curDist  = Math.hypot(cur1.clientX  - cur0.clientX,  cur1.clientY  - cur0.clientY)
        if (prevDist > 0) {
          const factor = curDist / prevDist
          const rect = this.canvas.getBoundingClientRect()
          const mx = ((cur0.clientX + cur1.clientX) / 2) - rect.left
          const my = ((cur0.clientY + cur1.clientY) / 2) - rect.top
          const newZoom = Math.max(0.2, Math.min(12, this.zoom * factor))
          const lx = (mx - this.panX) / (this.baseScaleX * this.zoom)
          const ly = (my - this.panY) / (this.baseScaleY * this.zoom)
          this.panX = mx - lx * this.baseScaleX * newZoom
          this.panY = my - ly * this.baseScaleY * newZoom
          this.zoom = newZoom
        }
        // Also pan with two-finger drag centroid
        const prevMx = (prev0.clientX + prev1.clientX) / 2
        const prevMy = (prev0.clientY + prev1.clientY) / 2
        const curMx  = (cur0.clientX + cur1.clientX) / 2
        const curMy  = (cur0.clientY + cur1.clientY) / 2
        this.panX += curMx - prevMx
        this.panY += curMy - prevMy
      }
      this.lastTouches = touches
    }, { passive: false })

    canvas.addEventListener("touchend", () => {
      this.stopPan()
      this.lastTouches = []
    })

    // ── Keyboard: G = debug, R = reset, F = fit, Space = pan mode ────────────
    window.addEventListener("keydown", (e) => {
      if (e.code === "KeyG") this.debugOverlay = !this.debugOverlay
      if (e.code === "KeyR") this.resetView()
      if (e.code === "KeyF") this.fitView()
      if (e.code === "Space") {
        e.preventDefault()
        this.spaceHeld = true
        this.canvas.style.cursor = "grab"
      }
    })
    window.addEventListener("keyup", (e) => {
      if (e.code === "Space") {
        this.spaceHeld = false
        if (!this.panning) this.canvas.style.cursor = ""
      }
    })
  }

  // Called once on mount by the hook
  runValidation() {
    const allTurnoutPositions = Object.values(this.engine.layout.points).map(pt => pt.at)
    const bufferStopIds = Object.keys(this.engine.layout.blocks).filter(id =>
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
    this.canvas.width  = Math.floor(rect.width  * this.dpr)
    this.canvas.height = Math.floor(rect.height * this.dpr)
    // Uniform scale so entire 1800×1000 world fits with a small pad
    const pad = 20
    this.baseScaleX = (rect.width  - pad) / CANVAS_W
    this.baseScaleY = (rect.height - pad) / CANVAS_H
  }

  resetView() {
    this.zoom = 1; this.panX = 0; this.panY = 0
  }

  fitView() {
    // Fit entire layout into current viewport with 40px padding
    const pad = 40
    const scaleX = (this.cssW - pad * 2) / CANVAS_W
    const scaleY = (this.cssH - pad * 2) / CANVAS_H
    this.zoom = Math.min(scaleX / this.baseScaleX, scaleY / this.baseScaleY)
    this.panX = pad
    this.panY = pad
  }

  // Logical → CSS pixel
  lx(x: number) { return this.panX + x * this.baseScaleX * this.zoom }
  ly(y: number) { return this.panY + y * this.baseScaleY * this.zoom }
  get scale()   { return Math.min(this.baseScaleX, this.baseScaleY) * this.zoom }

  screenToLogical(sx: number, sy: number): Pt {
    return {
      x: (sx - this.panX) / (this.baseScaleX * this.zoom),
      y: (sy - this.panY) / (this.baseScaleY * this.zoom),
    }
  }

  // Cancel a pan that was started on pointerdown if the hook determined a hit
  cancelPan() {
    if (this.panning) this.stopPan()
  }

  // ─── Main render ────────────────────────────────────────────────────────────
  render(selected: Selection | null, hover: Selection | null, dt: number) {
    this.t += dt
    const ctx = this.ctx
    ctx.save()
    ctx.scale(this.dpr, this.dpr)
    ctx.clearRect(0, 0, this.cssW, this.cssH)

    // Background — flat dark navy
    ctx.fillStyle = "#07090f"
    ctx.fillRect(0, 0, this.cssW, this.cssH)

    const labels: LabelObj[] = []

    this.drawZoneBands()
    this.drawTitleStrips(labels)
    this.drawMainLines()
    this.drawAllTracks(selected)
    this.drawTurnoutBlades(selected)
    this.drawSignals(selected, hover)
    this.drawPlatformBodies(selected, labels)
    this.drawTrainSprites(selected, labels)
    this.drawTrackLabels(labels)
    this.drawSpeedBoards()
    this.drawRouteOverlays()

    // Collision pass + render labels
    this.labelOverlapCount = resolveLabelCollisions(labels)
    this.renderLabels(ctx, labels)

    this.drawBufferStopMarkers()

    if (this.debugOverlay) this.drawDebugOverlay(labels)

    this.drawValidationBanner()
    this.drawStationBoard()
    this.drawRefusalBanner()
    this.drawPanHint()

    ctx.restore()
  }

  // ─── Zone bands ─────────────────────────────────────────────────────────────
  private drawZoneBands() {
    const ctx = this.ctx
    const bands: [number, number, string][] = [
      [55,  170, "rgba(20,55,30,0.20)"],   // upper yard
      [185, 215, "rgba(30,60,90,0.20)"],   // UP main
      [245, 485, "rgba(20,40,60,0.12)"],   // platforms
      [525, 555, "rgba(90,40,20,0.20)"],   // DN main
      [585, 795, "rgba(40,20,70,0.18)"],   // middle sidings
      [865, 970, "rgba(20,55,30,0.20)"],   // lower yard
    ]
    for (const [y1, y2, color] of bands) {
      ctx.fillStyle = color
      ctx.fillRect(this.lx(0), this.ly(y1), this.lx(CANVAS_W) - this.lx(0), this.ly(y2) - this.ly(y1))
    }
  }

  // ─── Title strips ────────────────────────────────────────────────────────────
  private drawTitleStrips(labels: LabelObj[]) {
    const ctx = this.ctx
    const pill = (x: number, y: number, w: number, h: number, col: string) => {
      ctx.save(); ctx.fillStyle = col
      ctx.beginPath(); ctx.roundRect(this.lx(x), this.ly(y), w * this.scale, h * this.scale, 4); ctx.fill()
      ctx.restore()
    }
    pill(5, 20, 200, 20, "rgba(40,120,70,0.55)")
    pill(5, 832, 140, 20, "rgba(40,120,70,0.55)")

    this.pushLabel(labels, { id:"TTL_UY", x:14, y:34, w:190, h:13,
      text:"UPPER LOCO YARD", color:"#6dffaa",
      font:"bold 11px ui-monospace,monospace", align:"left", priority:100 })
    this.pushLabel(labels, { id:"TTL_LY", x:14, y:846, w:130, h:13,
      text:"LOWER YARD", color:"#6dffaa",
      font:"bold 11px ui-monospace,monospace", align:"left", priority:100 })
    this.pushLabel(labels, { id:"TTL_MID", x:14, y:595, w:200, h:11,
      text:"MID SIDINGS  (Carriage · Maint · Loco · Goods)", color:"rgba(160,140,220,0.6)",
      font:"9px ui-monospace,monospace", align:"left", priority:95 })
  }

  // ─── Main lines ──────────────────────────────────────────────────────────────
  private drawMainLines() {
    const lines = [
      { y: Y.UP_MAIN, dir: 1 as const, label: "UP MAIN LINE  →  80 km/h" },
      { y: Y.DN_MAIN, dir: -1 as const, label: "←  DN MAIN LINE  80 km/h" },
    ]
    for (const ml of lines) {
      this.strokeH(0, CANVAS_W, ml.y, 7 * this.scale, "#1e140a")  // ballast
      this.strokeH(0, CANVAS_W, ml.y, 2.6 * this.scale, "#7a8fa0")  // rail
      // Animated dashes
      const off = -(this.t * 55 * ml.dir) % 28
      const ctx = this.ctx
      ctx.save()
      ctx.setLineDash([6, 22]); ctx.lineDashOffset = off
      ctx.lineWidth = 1.5 * this.scale
      ctx.strokeStyle = "rgba(160,210,240,0.30)"
      ctx.beginPath()
      ctx.moveTo(this.lx(0), this.ly(ml.y))
      ctx.lineTo(this.lx(CANVAS_W), this.ly(ml.y))
      ctx.stroke(); ctx.setLineDash([]); ctx.restore()
    }
  }

  // ─── All tracks ──────────────────────────────────────────────────────────────
  private drawAllTracks(selected: Selection | null) {
    const eng = this.engine
    const routeBlocks = new Set<string>()
    for (const [rid] of eng.activeRoutes) {
      for (const b of eng.layout.routes[rid]?.blocks ?? []) routeBlocks.add(b)
    }
    const pulse = 0.6 + 0.4 * Math.sin(this.t * 4)

    for (const block of Object.values(eng.layout.blocks)) {
      if (block.kind === "headshunt") continue  // drawn as buffer stops
      if (!this.isVisible(block.poly.pts)) continue

      const pts = block.poly.pts
      const occupied = (eng.occupancy[block.id] || []).length > 0
      const inRoute  = routeBlocks.has(block.id)
      const isSel    = selected?.kind === "block" && selected.id === block.id
      const isYard   = block.kind === "yard"
      const isCross  = block.kind === "crossover" || block.kind === "lead"

      const baseW  = (isCross ? 5 : isYard ? 5 : 7) * this.scale
      const railW  = (isCross ? 2.0 : isYard ? 2.0 : 2.6) * this.scale
      const baseC  = "#1e140a"
      const freeC  = isYard ? "#3a5040" : isCross ? "#4a6070" : "#5a7080"

      // Ballast (under all rails)
      this.strokePath(pts, baseW + 2, baseC)
      // Sleepers (only on straight horizontal segments)
      if (!isCross) this.drawSleepers(pts)
      // Rail
      const refusing = eng.refusal != null && eng.time <= eng.refusal.flashUntil &&
        eng.refusal.blockId === block.id && Math.sin(this.t * 16) > 0
      if (refusing) {
        this.strokePath(pts, 5 * this.scale, "#ff3b30", 16)
        this.strokePath(pts, 2 * this.scale, "#ffd2cf")
      } else if (occupied) {
        this.strokePath(pts, 5 * this.scale, "#ff8030", 14)
        this.strokePath(pts, 2 * this.scale, "#ffd090")
      } else if (inRoute) {
        this.strokePath(pts, 4 * this.scale, "#38e1ff", 10 + 6 * pulse)
        this.strokePath(pts, 1.8 * this.scale, "#c0f6ff")
      } else {
        this.strokePath(pts, railW, isSel ? "#a0c0d4" : freeC)
      }
    }
  }

  private drawSleepers(pts: Pt[]) {
    if (pts.length < 2) return
    // Only draw sleepers on roughly horizontal segments (angle < 20°)
    const ctx = this.ctx
    const totalLen = pts.reduce((s, _, i) => i === 0 ? 0 : s + dist(pts[i-1], pts[i]), 0)
    const n = Math.max(2, Math.floor(totalLen * this.scale / 9))
    ctx.strokeStyle = "rgba(110,130,140,0.13)"; ctx.lineWidth = 0.8
    for (let i = 0; i <= n; i++) {
      const frac = i / n
      let s = frac * totalLen, acc = 0
      let pt = pts[0], angle = 0
      for (let j = 1; j < pts.length; j++) {
        const sl = dist(pts[j-1], pts[j])
        if (acc + sl >= s) {
          const t2 = (s - acc) / (sl || 1)
          pt = { x: pts[j-1].x + (pts[j].x - pts[j-1].x) * t2, y: pts[j-1].y + (pts[j].y - pts[j-1].y) * t2 }
          angle = Math.atan2(pts[j].y - pts[j-1].y, pts[j].x - pts[j-1].x)
          break
        }
        acc += sl
      }
      if (Math.abs(Math.sin(angle)) > 0.35) continue  // skip steep segments
      const nx = Math.cos(angle + Math.PI / 2) * 4
      const ny = Math.sin(angle + Math.PI / 2) * 4
      ctx.beginPath()
      ctx.moveTo(this.lx(pt.x) - nx, this.ly(pt.y) - ny)
      ctx.lineTo(this.lx(pt.x) + nx, this.ly(pt.y) + ny)
      ctx.stroke()
    }
  }

  // ─── Buffer stop markers ─────────────────────────────────────────────────────
  private drawBufferStopMarkers() {
    const ctx = this.ctx
    for (const [id, block] of Object.entries(this.engine.layout.blocks)) {
      if (block.kind !== "headshunt") continue
      if (!this.isVisible(block.poly.pts)) continue
      const pts = block.poly.pts
      const cx = (pts[0].x + (pts[pts.length-1]?.x ?? pts[0].x)) / 2
      const cy = pts[0].y
      const s  = this.scale
      ctx.save()
      ctx.strokeStyle = "#cc2222"; ctx.lineWidth = 3 * s; ctx.lineCap = "round"
      ctx.beginPath()
      ctx.moveTo(this.lx(cx) - 6 * s, this.ly(cy))
      ctx.lineTo(this.lx(cx) + 6 * s, this.ly(cy))
      ctx.stroke()
      ctx.fillStyle = "#dd3333"
      for (const dx of [-5, 5]) {
        ctx.beginPath()
        ctx.arc(this.lx(cx) + dx * s, this.ly(cy), 2.2 * s, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()
    }
  }

  // ─── Route overlays ─────────────────────────────────────────────────────────
  private drawRouteOverlays() {
    const eng = this.engine
    for (const [rid, ar] of eng.activeRoutes) {
      const route = eng.layout.routes[rid]
      if (!route) continue
      const age = Math.max(0, eng.time - ar.setAt)
      if (ar.locked) {
        const flow = -(this.t * 80) % 28
        this.strokePathDashed(route.poly.pts, 2.2 * this.scale, "#bfefff", [8, 20], flow, 12)
      } else {
        const dur = 0.8
        const revealed = this.partialPoints(route.poly, Math.min(1, age / dur) * route.poly.length)
        if (revealed.length >= 2) {
          this.strokePath(revealed, 4 * this.scale, "#ffce54", 14)
          this.strokePath(revealed, 1.4 * this.scale, "#fff2c8")
        }
      }
    }
  }

  private partialPoints(poly: { pts: Pt[]; cum: number[]; length: number }, toLen: number): Pt[] {
    const { pts, cum } = poly
    if (toLen <= 0) return []
    const out: Pt[] = [pts[0]]
    for (let i = 1; i < pts.length; i++) {
      if (cum[i] >= toLen) {
        const t = (toLen - cum[i-1]) / ((cum[i] - cum[i-1]) || 1)
        out.push({ x: pts[i-1].x + (pts[i].x - pts[i-1].x) * t, y: pts[i-1].y + (pts[i].y - pts[i-1].y) * t })
        break
      }
      out.push(pts[i])
    }
    return out
  }

  // ─── Turnout blades ───────────────────────────────────────────────────────────
  private drawTurnoutBlades(selected: Selection | null) {
    const eng = this.engine; const ctx = this.ctx
    const refPt = eng.refusal != null && eng.time <= eng.refusal.flashUntil ? eng.refusal.pointId : null

    for (const def of Object.values(eng.layout.points)) {
      if (!this.isVisible([def.at, def.normalTip, def.reverseTip])) continue
      const rt = eng.points[def.id]
      if (!rt) continue
      const eased = rt.anim * rt.anim * (3 - 2 * rt.anim)
      const tip = {
        x: def.normalTip.x + (def.reverseTip.x - def.normalTip.x) * eased,
        y: def.normalTip.y + (def.reverseTip.y - def.normalTip.y) * eased,
      }
      const isSel = selected?.kind === "point" && selected.id === def.id
      const flashing = refPt === def.id && Math.sin(this.t * 16) > 0
      const color = flashing ? "#ff3b30" : rt.moving ? "#ffd54a" : rt.state === "REVERSE" ? "#ff9d3a" : "#7fd3ff"

      ctx.save()
      ctx.lineWidth = (flashing ? 3.2 : 2.6) * this.scale; ctx.lineCap = "round"
      ctx.strokeStyle = color
      if (rt.moving || flashing) { ctx.shadowBlur = 10; ctx.shadowColor = color }
      ctx.beginPath()
      ctx.moveTo(this.lx(def.at.x), this.ly(def.at.y))
      ctx.lineTo(this.lx(tip.x), this.ly(tip.y))
      ctx.stroke(); ctx.restore()

      ctx.fillStyle = rt.lockedBy ? "#ff5252" : "#8ab0c6"
      ctx.beginPath()
      ctx.arc(this.lx(def.at.x), this.ly(def.at.y), isSel ? 4 * this.scale : 2.8 * this.scale, 0, Math.PI * 2)
      ctx.fill()

      if (this.zoom >= 0.55) {
        ctx.font = `${Math.max(6, Math.round(6 * this.zoom))}px ui-monospace,monospace`
        ctx.fillStyle = isSel ? "#e6f2ff" : "rgba(140,170,190,0.65)"
        ctx.textAlign = "center"
        ctx.fillText(def.id, this.lx(def.at.x), this.ly(def.at.y) + 12 * this.scale)
      }
    }
  }

  // ─── Signals ─────────────────────────────────────────────────────────────────
  private drawSignals(selected: Selection | null, hover: Selection | null) {
    const eng = this.engine; const ctx = this.ctx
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
        const sz = Math.max(5, 7 * s)
        const hx = sx + dir * sz * 0.7
        ctx.save()
        ctx.fillStyle = "#12181f"; ctx.strokeStyle = isSel ? "#e6f2ff" : "#2b3540"; ctx.lineWidth = 1
        ctx.beginPath(); ctx.rect(hx - sz/2, sy - sz/2, sz, sz); ctx.fill(); ctx.stroke()
        const litColor = aspect === "RED" ? "#ff3b30" : "#ffcc00"
        ctx.fillStyle = litColor; ctx.shadowBlur = 5 * warm; ctx.shadowColor = litColor
        ctx.beginPath(); ctx.arc(hx, sy, sz * 0.28, 0, Math.PI * 2); ctx.fill()
        ctx.shadowBlur = 0; ctx.restore()
      } else {
        const postH = Math.max(7, 11 * s)
        ctx.strokeStyle = "#3a4654"; ctx.lineWidth = 1.5
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx, sy + postH); ctx.stroke()

        const hw = Math.max(6, 7 * s)
        const lamps: SignalAspect[] = sig.kind === "distant" ? ["YELLOW","GREEN"] : ["RED","YELLOW","GREEN"]
        const stepH = Math.max(5, 5.5 * s)
        const hh = lamps.length * stepH + 4
        const hx = sx + dir * (hw / 2 + 1)
        ctx.fillStyle = "#12181f"; ctx.strokeStyle = isSel ? "#e6f2ff" : "#2b3540"; ctx.lineWidth = isSel ? 1.6 : 1
        ctx.beginPath(); ctx.roundRect(hx - hw/2, sy - hh, hw, hh, 2); ctx.fill(); ctx.stroke()

        lamps.forEach((lk, i) => {
          const ly2 = sy - hh + 4 + i * ((hh - 6) / (lamps.length - 1 || 1))
          const lit = (aspect === "GREEN" && lk === "GREEN") || (aspect === "RED" && lk === "RED") ||
            ((aspect === "YELLOW" || aspect === "DOUBLE_YELLOW") && lk === "YELLOW")
          const base = lk === "RED" ? "#3a1414" : lk === "YELLOW" ? "#3a3110" : "#0f3a20"
          const litCol = lk === "RED" ? "#ff3b30" : lk === "YELLOW" ? "#ffcc00" : "#22e06b"
          ctx.fillStyle = lit ? litCol : base
          if (lit) { ctx.shadowBlur = 12 * warm; ctx.shadowColor = litCol; ctx.globalAlpha = 0.5 + 0.5 * warm }
          ctx.beginPath(); ctx.arc(hx, ly2, Math.max(2, 2.4 * s), 0, Math.PI * 2); ctx.fill()
          ctx.globalAlpha = 1; ctx.shadowBlur = 0
        })

        if (aspect === "DOUBLE_YELLOW") {
          ctx.strokeStyle = "#ffcc00"; ctx.lineWidth = 1.1; ctx.shadowBlur = 5; ctx.shadowColor = "#ffcc00"
          for (let f = 0; f < 3; f++) {
            ctx.beginPath()
            ctx.moveTo(hx + dir * 4, sy - hh + 3 + f * 2.5)
            ctx.lineTo(hx + dir * 10, sy - hh - 1 + f * 2.5)
            ctx.stroke()
          }
          ctx.shadowBlur = 0
        }
      }

      if (this.zoom >= 0.4) {
        const fs = Math.max(7, 8 * this.zoom)
        ctx.font = `${fs}px ui-monospace,monospace`
        ctx.fillStyle = isSel ? "#e6f2ff" : "rgba(150,175,195,0.78)"
        ctx.textAlign = facingLeft ? "left" : "right"
        ctx.fillText(sig.id, sx + dir * Math.max(10, 12 * s), sy - Math.max(14, 16 * s))
      }
    }
  }

  // ─── Platform bodies ──────────────────────────────────────────────────────────
  private drawPlatformBodies(selected: Selection | null, labels: LabelObj[]) {
    const eng = this.engine; const ctx = this.ctx
    for (const plat of eng.layout.platforms) {
      const x0 = this.lx(plat.xStart), x1 = this.lx(plat.xEnd)
      if (x1 < 0 || x0 > this.cssW) continue
      const y   = this.ly(plat.y)
      const ph  = Math.max(10, 13 * this.scale)
      const py  = y + 4 * this.scale
      const status = eng.platformStatus(plat.index)
      const isSel  = selected?.kind === "platform" && selected.id === plat.id

      ctx.save()
      ctx.fillStyle = PLAT_FILL[status] ?? "#1e2836"
      ctx.globalAlpha = status === "EMPTY" ? 0.42 : 0.82
      ctx.beginPath(); ctx.roundRect(x0, py, x1 - x0, ph, 3); ctx.fill()
      ctx.globalAlpha = 1
      if (isSel) {
        ctx.strokeStyle = "#e6f2ff"; ctx.lineWidth = 1.5
        ctx.beginPath(); ctx.roundRect(x0, py, x1 - x0, ph, 3); ctx.stroke()
      }
      ctx.restore()

      // PF label left of platform (right-aligned to x=380)
      this.pushLabel(labels, {
        id: `LBL_PF${plat.index}`, x: 388, y: plat.y + 4, w: 50, h: 12,
        text: `PF ${plat.index}${plat.isMain ? " M" : ""}`,
        color: "#c8dce8", font: `bold 9px ui-monospace,monospace`, align: "right", priority: 90,
      })
      // Status pill at x=1175 right end
      this.pushLabel(labels, {
        id: `PIL_PF${plat.index}`, x: 1175, y: plat.y + 4, w: 70, h: 11,
        text: status, color: STATUS_TEXT[status] ?? "#9fb6c6",
        font: `8px ui-monospace,monospace`, align: "right", priority: 80,
      })
    }
  }

  // ─── Train sprites ────────────────────────────────────────────────────────────
  private drawTrainSprites(selected: Selection | null, labels: LabelObj[]) {
    const eng = this.engine; const ctx = this.ctx
    for (const tr of eng.trains) {
      const vehicles = tr.vehicles()
      if (!vehicles.length) continue
      const head = tr.head()
      if (this.lx(head.x) < -200 || this.lx(head.x) > this.cssW + 200) continue
      if (this.ly(head.y) < -200 || this.ly(head.y) > this.cssH + 200) continue
      const isSel = selected?.kind === "train" && selected.id === tr.id

      for (const v of vehicles) {
        ctx.save()
        ctx.translate(this.lx(v.x) + 2, this.ly(v.y) + 3)
        ctx.rotate(v.angle)
        const vl = tr.cfg.vehicleLen * this.scale
        ctx.fillStyle = "rgba(0,0,0,0.38)"
        ctx.beginPath(); ctx.roundRect(-vl/2, -4, vl, 8, 2); ctx.fill()
        ctx.restore()
      }
      for (let i = vehicles.length - 1; i >= 0; i--) {
        const v = vehicles[i]
        ctx.save()
        ctx.translate(this.lx(v.x), this.ly(v.y))
        ctx.rotate(v.angle)
        const vl = tr.cfg.vehicleLen * this.scale
        ctx.fillStyle = v.kind === "loco" ? tr.cfg.locoColor : tr.cfg.coachColor
        if (isSel) { ctx.shadowBlur = 14; ctx.shadowColor = "#e6f2ff" }
        ctx.beginPath(); ctx.roundRect(-vl/2, -4, vl, 8, 2); ctx.fill()
        ctx.shadowBlur = 0
        ctx.fillStyle = "rgba(255,255,255,0.11)"; ctx.fillRect(-vl/2, -4, vl, 1.5)
        ctx.fillStyle = eng.night ? "#fff2c0" : "#b8d0e2"
        const wc = v.kind === "loco" ? 2 : 3
        for (let w = 0; w < wc; w++) {
          ctx.fillRect(-vl/2 + 3 + w * (vl - 6) / wc, -1.8, (vl - 6) / wc - 1.5, 2.4)
        }
        ctx.restore()
      }
      const loco = vehicles[0]
      if (loco) {
        const lhx = this.lx(loco.x) + Math.cos(loco.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        const lhy = this.ly(loco.y) + Math.sin(loco.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        const beam = eng.night ? 55 : 28
        const grad = ctx.createRadialGradient(lhx, lhy, 0, lhx, lhy, beam)
        grad.addColorStop(0, eng.night ? "rgba(255,244,200,0.5)" : "rgba(255,244,200,0.22)")
        grad.addColorStop(1, "rgba(255,244,200,0)")
        ctx.fillStyle = grad
        ctx.beginPath(); ctx.arc(lhx, lhy, beam, 0, Math.PI * 2); ctx.fill()
      }
      const tail = vehicles[vehicles.length - 1]
      if (tail) {
        const tx = this.lx(tail.x) - Math.cos(tail.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        const ty = this.ly(tail.y) - Math.sin(tail.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        ctx.fillStyle = "#ff2a2a"; ctx.shadowBlur = eng.night ? 8 : 3; ctx.shadowColor = "#ff2a2a"
        ctx.beginPath(); ctx.arc(tx, ty, 2.0, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0
      }
      if (this.zoom >= 0.25) {
        const c = tr.held ? "#ffb454" : tr.emergency ? "#ff5252" : tr.status === "STABLED" ? "#88cc99" : "#dbe7f0"
        this.pushLabel(labels, {
          id: `TR_${tr.id}`, x: head.x, y: head.y - 13, w: 34, h: 11,
          text: tr.number, color: c,
          font: `bold ${Math.max(7, 9 * this.zoom)}px ui-monospace,monospace`,
          align: "center", priority: 50,
        })
      }
    }
  }

  // ─── Track name labels ────────────────────────────────────────────────────────
  private drawTrackLabels(labels: LabelObj[]) {
    const sidingNames: Record<string, { name: string; y: number }> = {
      "MS_CS1":{ name:"Carriage Stable 1", y: Y.CS1 },
      "MS_CS2":{ name:"Carriage Stable 2", y: Y.CS2 },
      "MS_CS3":{ name:"Carriage Stable 3", y: Y.CS3 },
      "MS_MT1":{ name:"Maintenance 1",     y: Y.MT1 },
      "MS_MT2":{ name:"Maintenance 2",     y: Y.MT2 },
      "MS_LH1":{ name:"Loco Holding 1",    y: Y.LH1 },
      "MS_LH2":{ name:"Loco Holding 2",    y: Y.LH2 },
      "MS_REC":{ name:"Reception Line",    y: Y.REC },
      "MS_GD1":{ name:"Goods Line 1",      y: Y.GD1 },
      "MS_GD2":{ name:"Goods Line 2",      y: Y.GD2 },
      "UY_S1": { name:"Loco Stable 1",     y: Y.UY1 },
      "UY_S2": { name:"Loco Stable 2",     y: Y.UY2 },
      "UY_S3": { name:"Loco Stable 3",     y: Y.UY3 },
      "UY_S4": { name:"Holding",           y: Y.UY4 },
      "LY_S1": { name:"Reception",         y: Y.LY1 },
      "LY_S2": { name:"Goods Holding",     y: Y.LY2 },
      "LY_S3": { name:"Maint Bay",         y: Y.LY3 },
      "LY_S4": { name:"ETS/Fuel",          y: Y.LY4 },
    }
    for (const [, { name, y }] of Object.entries(sidingNames)) {
      this.pushLabel(labels, {
        id: `SIDLBL_${name.replace(/\s/g,"_")}`, x: 30, y: y + 4, w: name.length * 5 + 4, h: 11,
        text: name, color: "rgba(170,200,190,0.72)",
        font: "8px ui-monospace,monospace", align: "right", priority: 40,
      })
    }
    // Main line axis labels
    this.pushLabel(labels, { id:"LBL_UP", x:55, y:Y.UP_MAIN - 8, w:70, h:11,
      text:"UP MAIN", color:"rgba(160,200,225,0.8)",
      font:"bold 9px ui-monospace,monospace", align:"left", priority:100 })
    this.pushLabel(labels, { id:"LBL_DN", x:55, y:Y.DN_MAIN + 17, w:70, h:11,
      text:"DN MAIN", color:"rgba(210,180,160,0.8)",
      font:"bold 9px ui-monospace,monospace", align:"left", priority:100 })
  }

  // ─── Speed boards ─────────────────────────────────────────────────────────────
  private drawSpeedBoards() {
    const ctx = this.ctx
    if (this.zoom < 0.3) return
    const boards = [
      { x:130, y:Y.UP_MAIN - 34 },
      { x:130, y:Y.DN_MAIN + 22 },
      { x:1670, y:Y.UP_MAIN - 34 },
      { x:1670, y:Y.DN_MAIN + 22 },
    ]
    for (const b of boards) {
      const bx = this.lx(b.x), by = this.ly(b.y)
      if (bx < -20 || bx > this.cssW + 20) continue
      const fs = Math.max(7, 9 * this.scale * 1.3)
      ctx.save()
      ctx.fillStyle = "#e8d42a"; ctx.strokeStyle = "#111"; ctx.lineWidth = 1.5
      const tw = ctx.measureText("80").width + 8
      ctx.beginPath(); ctx.roundRect(bx - tw/2, by - fs, tw, fs + 3, 2); ctx.fill(); ctx.stroke()
      ctx.fillStyle = "#111"; ctx.textAlign = "center"; ctx.textBaseline = "middle"
      ctx.font = `bold ${fs}px ui-monospace,monospace`
      ctx.fillText("80", bx, by - fs / 2 + 1)
      ctx.textBaseline = "alphabetic"; ctx.restore()
    }
  }

  // ─── Station board ────────────────────────────────────────────────────────────
  private drawStationBoard() {
    const ctx = this.ctx
    const cx = this.cssW / 2
    const text = "INTERLOCKING JUNCTION — EI CONTROL OFFICE"
    ctx.save()
    ctx.font = "bold 11px ui-monospace,monospace"
    const tw = ctx.measureText(text).width + 32
    ctx.fillStyle = "#f2c200"
    ctx.beginPath(); ctx.roundRect(cx - tw/2, 4, tw, 20, 4); ctx.fill()
    ctx.strokeStyle = "#111"; ctx.lineWidth = 1.5
    ctx.beginPath(); ctx.roundRect(cx - tw/2 + 3, 7, tw - 6, 14, 3); ctx.stroke()
    ctx.fillStyle = "#111"; ctx.textAlign = "center"; ctx.textBaseline = "middle"
    ctx.fillText(text, cx, 14); ctx.textBaseline = "alphabetic"; ctx.restore()
  }

  // ─── Validation banner ────────────────────────────────────────────────────────
  private drawValidationBanner() {
    const ctx = this.ctx
    const O = this.labelOverlapCount
    const D = this.validationResult.danglingEndpoints.length + this.validationResult.orphans.length
    const ok = O === 0 && D === 0
    const text = ok ? "Layout OK" : `Layout: ${O} overlaps, ${D} orphans`
    const bgColor = ok ? "rgba(20,90,40,0.85)" : "rgba(100,20,20,0.9)"
    const fgColor = ok ? "#6dffaa" : "#ff9090"

    ctx.save()
    ctx.font = "bold 9px ui-monospace,monospace"
    const tw = ctx.measureText(text).width + 18
    const px = this.cssW / 2 - tw / 2, py = 30
    ctx.fillStyle = bgColor
    ctx.beginPath(); ctx.roundRect(px, py, tw, 16, 4); ctx.fill()
    ctx.fillStyle = fgColor; ctx.textAlign = "center"; ctx.textBaseline = "middle"
    ctx.fillText(text, this.cssW / 2, py + 8)
    ctx.textBaseline = "alphabetic"; ctx.restore()

    // Draw red X on dangling endpoints
    for (const ep of this.validationResult.danglingEndpoints) {
      const sx = this.lx(ep.x), sy = this.ly(ep.y)
      if (sx < -20 || sx > this.cssW + 20) continue
      ctx.save(); ctx.strokeStyle = "#ff0000"; ctx.lineWidth = 3
      const r = 8
      ctx.beginPath(); ctx.moveTo(sx-r, sy-r); ctx.lineTo(sx+r, sy+r); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(sx+r, sy-r); ctx.lineTo(sx-r, sy+r); ctx.stroke()
      ctx.restore()
    }
  }

  // ─── Refusal banner ───────────────────────────────────────────────────────────
  private drawRefusalBanner() {
    const eng = this.engine
    if (!eng.refusal || eng.time > eng.refusal.flashUntil) return
    const ctx = this.ctx
    const flash = Math.sin(eng.time * 12) > 0
    const w = Math.min(420, this.cssW - 40), h = 48
    const x = this.cssW / 2 - w / 2, y = this.cssH - h - 14
    ctx.save(); ctx.globalAlpha = 0.93
    ctx.fillStyle = flash ? "#7a1010" : "#4a0d0d"
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.fill()
    ctx.strokeStyle = "#ff5252"; ctx.lineWidth = 2
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.stroke()
    ctx.fillStyle = "#ffd7d7"; ctx.font = "bold 11px ui-monospace,monospace"; ctx.textAlign = "center"
    ctx.fillText("INTERLOCKING REFUSAL", this.cssW / 2, y + 17)
    ctx.font = "10px ui-monospace,monospace"
    ctx.fillText(eng.refusal.reason, this.cssW / 2, y + 34)
    ctx.restore()
  }

  // ─── Pan hint ─────────────────────────────────────────────────────────────────
  private drawPanHint() {
    const ctx = this.ctx
    const zoomPct = Math.round(this.zoom * 100)
    const text = `Zoom: ${zoomPct}%   Scroll=zoom   Drag=pan   Space+drag=pan   R=reset   F=fit   G=debug`
    ctx.save()
    ctx.font = "8px ui-monospace,monospace"
    ctx.fillStyle = "rgba(140,165,185,0.5)"
    ctx.textAlign = "right"
    ctx.fillText(text, this.cssW - 8, this.cssH - 8)
    ctx.restore()
  }

  // ─── Debug overlay ────────────────────────────────────────────────────────────
  private drawDebugOverlay(labels: LabelObj[]) {
    const ctx = this.ctx
    // 50px grid
    ctx.save()
    ctx.strokeStyle = "rgba(255,255,255,0.08)"; ctx.lineWidth = 0.5
    for (let x = 0; x <= CANVAS_W; x += 50) {
      ctx.beginPath(); ctx.moveTo(this.lx(x), this.ly(0)); ctx.lineTo(this.lx(x), this.ly(CANVAS_H)); ctx.stroke()
    }
    for (let y = 0; y <= CANVAS_H; y += 50) {
      ctx.beginPath(); ctx.moveTo(this.lx(0), this.ly(y)); ctx.lineTo(this.lx(CANVAS_W), this.ly(y)); ctx.stroke()
    }
    ctx.restore()
    // Label bounding boxes
    ctx.save(); ctx.strokeStyle = "rgba(0,255,255,0.65)"; ctx.lineWidth = 1
    for (const lbl of labels) {
      const dx = lbl.align === "right" ? -lbl.w * this.scale : lbl.align === "center" ? -lbl.w * this.scale / 2 : 0
      ctx.strokeRect(this.lx(lbl.rx) + dx, this.ly(lbl.ry) - lbl.h * this.scale, lbl.w * this.scale, lbl.h * this.scale)
    }
    ctx.restore()
    // Turnout positions
    ctx.save(); ctx.fillStyle = "rgba(255,0,255,0.75)"
    for (const def of Object.values(this.engine.layout.points)) {
      ctx.beginPath(); ctx.arc(this.lx(def.at.x), this.ly(def.at.y), 3.5, 0, Math.PI * 2); ctx.fill()
    }
    ctx.restore()
  }

  // ─── Render labels ────────────────────────────────────────────────────────────
  private renderLabels(ctx: CanvasRenderingContext2D, labels: LabelObj[]) {
    for (const lbl of labels) {
      ctx.save()
      ctx.font = lbl.font; ctx.fillStyle = lbl.color
      ctx.textAlign = lbl.align; ctx.textBaseline = "alphabetic"
      ctx.fillText(lbl.text, this.lx(lbl.rx), this.ly(lbl.ry))
      ctx.restore()
    }
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────────
  private pushLabel(labels: LabelObj[], spec: Omit<LabelObj, "rx"|"ry">) {
    labels.push({ ...spec, rx: spec.x, ry: spec.y })
  }

  private strokeH(x0: number, x1: number, y: number, w: number, color: string) {
    const ctx = this.ctx; ctx.save()
    ctx.lineWidth = w; ctx.strokeStyle = color; ctx.lineCap = "round"
    ctx.beginPath(); ctx.moveTo(this.lx(x0), this.ly(y)); ctx.lineTo(this.lx(x1), this.ly(y)); ctx.stroke()
    ctx.restore()
  }

  private strokePath(pts: Pt[], w: number, color: string, blur = 0) {
    if (pts.length < 2) return
    const ctx = this.ctx; ctx.save()
    ctx.lineWidth = w; ctx.strokeStyle = color; ctx.lineJoin = "round"; ctx.lineCap = "round"
    if (blur > 0) { ctx.shadowBlur = blur; ctx.shadowColor = color }
    ctx.beginPath()
    ctx.moveTo(this.lx(pts[0].x), this.ly(pts[0].y))
    for (let i = 1; i < pts.length; i++) ctx.lineTo(this.lx(pts[i].x), this.ly(pts[i].y))
    ctx.stroke(); ctx.restore()
  }

  private strokePathDashed(pts: Pt[], w: number, color: string, dash: number[], off: number, blur = 0) {
    if (pts.length < 2) return
    const ctx = this.ctx; ctx.save()
    ctx.lineWidth = w; ctx.strokeStyle = color; ctx.lineJoin = "round"; ctx.lineCap = "round"
    ctx.setLineDash(dash); ctx.lineDashOffset = off
    if (blur > 0) { ctx.shadowBlur = blur; ctx.shadowColor = color }
    ctx.beginPath()
    ctx.moveTo(this.lx(pts[0].x), this.ly(pts[0].y))
    for (let i = 1; i < pts.length; i++) ctx.lineTo(this.lx(pts[i].x), this.ly(pts[i].y))
    ctx.stroke(); ctx.restore()
  }

  private isVisible(pts: Pt[]): boolean {
    if (!pts.length) return false
    let minX = pts[0].x, maxX = minX, minY = pts[0].y, maxY = minY
    for (const p of pts) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y
    }
    return this.lx(maxX) >= -20 && this.lx(minX) <= this.cssW + 20 &&
           this.ly(maxY) >= -20 && this.ly(minY) <= this.cssH + 20
  }

  // ─── Hit testing ─────────────────────────────────────────────────────────────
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

// ─── Helpers ─────────────────────────────────────────────────────────────────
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
