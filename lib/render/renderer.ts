import type { Engine } from "../sim/engine"
import { sampleAt, dist, type Pt } from "../sim/geometry"
import type { SignalAspect } from "../sim/types"

export interface Selection {
  kind: "signal" | "point" | "train" | "platform" | "block"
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
  scale = 1
  offX = 0
  offY = 0
  dpr = 1
  cssW = 0
  cssH = 0
  t = 0 // animation clock for pulses
  // per-signal aspect transition tracking (wall-clock based warm-up glow)
  private sigState: Record<string, { aspect: SignalAspect; changedAt: number }> = {}

  constructor(canvas: HTMLCanvasElement, engine: Engine) {
    this.canvas = canvas
    this.ctx = canvas.getContext("2d")!
    this.engine = engine
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect()
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.cssW = rect.width
    this.cssH = rect.height
    this.canvas.width = Math.floor(rect.width * this.dpr)
    this.canvas.height = Math.floor(rect.height * this.dpr)
    const { width, height } = this.engine.layout
    const pad = 30
    this.scale = Math.min((rect.width - pad) / width, (rect.height - pad) / height)
    this.offX = (rect.width - width * this.scale) / 2
    this.offY = (rect.height - height * this.scale) / 2
  }

  wx(x: number) {
    return this.offX + x * this.scale
  }
  wy(y: number) {
    return this.offY + y * this.scale
  }
  screenToWorld(sx: number, sy: number): Pt {
    return { x: (sx - this.offX) / this.scale, y: (sy - this.offY) / this.scale }
  }

  // ------------------------------------------------------------------- frame
  render(selected: Selection | null, hover: Selection | null, dt: number) {
    this.t += dt
    const ctx = this.ctx
    const eng = this.engine
    const night = eng.night
    ctx.save()
    ctx.scale(this.dpr, this.dpr)
    ctx.clearRect(0, 0, this.cssW, this.cssH)

    // background
    ctx.fillStyle = night ? "#04060a" : "#0a0e14"
    ctx.fillRect(0, 0, this.cssW, this.cssH)
    this.drawGrid()

    this.drawMainLines()
    this.drawTracks(selected, hover)
    this.drawReleaseAnims()
    this.drawRouteOverlays()
    this.drawPoints(selected)
    this.drawPlatforms(selected)
    this.drawTrains(selected)
    this.drawSignals(selected, hover)
    this.drawStationBoard()
    this.drawRefusal()

    ctx.restore()
  }

  private drawGrid() {
    const ctx = this.ctx
    const step = 28
    ctx.strokeStyle = this.engine.night ? "rgba(70,120,160,0.05)" : "rgba(90,130,160,0.07)"
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let x = 0; x < this.cssW; x += step) {
      ctx.moveTo(x, 0)
      ctx.lineTo(x, this.cssH)
    }
    for (let y = 0; y < this.cssH; y += step) {
      ctx.moveTo(0, y)
      ctx.lineTo(this.cssW, y)
    }
    ctx.stroke()
  }

  private strokePoly(pts: Pt[], width: number, color: string, blur = 0) {
    const ctx = this.ctx
    ctx.save()
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.lineJoin = "round"
    ctx.lineCap = "round"
    if (blur > 0) {
      ctx.shadowBlur = blur
      ctx.shadowColor = color
    }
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
    if (blur > 0) {
      ctx.shadowBlur = blur
      ctx.shadowColor = color
    }
    ctx.beginPath()
    ctx.moveTo(this.wx(pts[0].x), this.wy(pts[0].y))
    for (let i = 1; i < pts.length; i++) ctx.lineTo(this.wx(pts[i].x), this.wy(pts[i].y))
    ctx.stroke()
    ctx.restore()
  }

  // Draw Up Main Line (top, rightbound) and Down Main Line (bottom, leftbound)
  // with animated flow dashes, direction chevrons, and labels.
  private drawMainLines() {
    const eng = this.engine
    const ctx = this.ctx
    const w = eng.layout.width
    const pad = 40
    const lines: { y: number; dir: 1 | -1; label: string; dirLabel: string }[] = [
      { y: eng.layout.upMainY, dir: 1, label: "UP MAIN LINE (80 km/h)", dirLabel: "→" },
      { y: eng.layout.dnMainY, dir: -1, label: "DOWN MAIN LINE (80 km/h)", dirLabel: "←" },
    ]
    for (const tl of lines) {
      const pts = [
        { x: -pad, y: tl.y },
        { x: w + pad, y: tl.y },
      ]
      this.strokePoly(pts, 6 * this.scale + 0.5, "#141a22")
      this.strokePoly(pts, 2.6 * this.scale, "#4d6b82")
      const off = -(this.t * 60 * tl.dir) % 40
      this.strokePolyDashed(pts, 1.5 * this.scale, "rgba(140,200,235,0.40)", [3, 37], off, 0)
      // direction chevrons
      ctx.save()
      ctx.fillStyle = "rgba(150,195,225,0.55)"
      const y = this.wy(tl.y)
      for (let x = 160; x < w - 160; x += 160) {
        const sx = this.wx(x)
        ctx.beginPath()
        ctx.moveTo(sx - tl.dir * 5, y - 5)
        ctx.lineTo(sx + tl.dir * 5, y)
        ctx.lineTo(sx - tl.dir * 5, y + 5)
        ctx.closePath()
        ctx.fill()
      }
      ctx.restore()
      // line label plate
      ctx.save()
      ctx.font = "bold 9px ui-monospace, monospace"
      ctx.fillStyle = "rgba(160,200,225,0.8)"
      ctx.textAlign = tl.dir > 0 ? "left" : "right"
      const lx = tl.dir > 0 ? this.wx(30) : this.wx(w - 30)
      ctx.fillText(tl.label, lx, this.wy(tl.y) - 11)
      ctx.fillStyle = "rgba(180,210,230,0.6)"
      ctx.fillText(tl.dirLabel, lx + (tl.dir > 0 ? 2 : -2), this.wy(tl.y) + 14)
      ctx.restore()
    }
  }

  // Cinematic overlays for every active interlocked route: an establishing
  // sweep while points are locking, then flowing "current" once locked.
  private drawRouteOverlays() {
    const eng = this.engine
    for (const [rid, ar] of eng.activeRoutes) {
      const route = eng.layout.routes[rid]
      if (!route) continue
      const pts = route.poly.pts
      const total = route.poly.length
      const age = Math.max(0, eng.time - ar.setAt)

      if (!ar.locked) {
        // establishing: a bright head races along the route as points throw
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
        // locked: steady cyan spine + flowing light in the travel direction
        const flow = -(this.t * 90) % 30
        this.strokePolyDashed(pts, 2.4 * this.scale, "#bfefff", [10, 20], flow, eng.night ? 16 : 9)
      }
    }
  }

  // Fading release sweep played once a route has been dropped.
  private drawReleaseAnims() {
    const eng = this.engine
    for (const rel of eng.releasing) {
      const life = (rel.until - rel.at) || 1
      const p = Math.min(1, Math.max(0, (eng.time - rel.at) / life))
      // shrink the glow from the entry end toward the exit while fading out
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

  private drawTracks(selected: Selection | null, hover: Selection | null) {
    const eng = this.engine
    // which blocks belong to active routes
    const routeBlocks = new Set<string>()
    for (const [rid] of eng.activeRoutes) {
      for (const b of eng.layout.routes[rid].blocks) routeBlocks.add(b)
    }
    const pulse = 0.6 + 0.4 * Math.sin(this.t * 4)

    for (const block of Object.values(eng.layout.blocks)) {
      const pts = block.poly.pts
      const occupied = (eng.occupancy[block.id] || []).length > 0
      const inRoute = routeBlocks.has(block.id)
      const isSel = selected?.kind === "block" && selected.id === block.id
      const isHover = hover?.kind === "block" && hover.id === block.id

      // base rail bed
      this.strokePoly(pts, 6 * this.scale + 0.5, "#161c24")
      // sleeper ticks for platform/approach straight blocks
      this.drawSleepers(block.poly, block.kind)

      // flash the offending track when the interlocking refuses a route
      const refusing =
        eng.refusal != null &&
        eng.time <= eng.refusal.flashUntil &&
        eng.refusal.blockId === block.id &&
        Math.sin(this.t * 16) > 0

      if (refusing) {
        this.strokePoly(pts, 4.6 * this.scale, "#ff3b30", 18)
        this.strokePoly(pts, 2.2 * this.scale, "#ffd2cf")
      } else if (occupied) {
        this.strokePoly(pts, 4.4 * this.scale, OCC_GLOW, 16 * (eng.night ? 1.4 : 1))
        this.strokePoly(pts, 2.2 * this.scale, "#ffd9a0")
      } else if (inRoute) {
        const g = eng.night ? 16 : 10
        this.strokePoly(pts, 3.8 * this.scale, ROUTE_GLOW, g * (0.7 + 0.3 * pulse) + 3)
        this.strokePoly(pts, 1.7 * this.scale, "#cdf6ff")
      } else {
        this.strokePoly(pts, 2.4 * this.scale, isSel ? "#8fb2c9" : "#4a5866")
      }
      if (isHover && !occupied && !inRoute) this.strokePoly(pts, 2.6 * this.scale, "#7d93a6")

      // block id label
      if (block.kind !== "lead") this.drawBlockLabel(block.id, block.poly)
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
      const p = sampleAt({ pts: poly.pts, cum: cumOf(poly.pts), length: poly.length }, s)
      const nx = Math.cos(p.angle + Math.PI / 2)
      const ny = Math.sin(p.angle + Math.PI / 2)
      ctx.beginPath()
      ctx.moveTo(this.wx(p.x) - nx * 5, this.wy(p.y) - ny * 5)
      ctx.lineTo(this.wx(p.x) + nx * 5, this.wy(p.y) + ny * 5)
      ctx.stroke()
    }
  }

  private drawBlockLabel(id: string, poly: { pts: Pt[]; length: number }) {
    const mid = sampleAt({ pts: poly.pts, cum: cumOf(poly.pts), length: poly.length }, poly.length / 2)
    const ctx = this.ctx
    ctx.save()
    ctx.font = `${Math.max(8, 8.5)}px ui-monospace, monospace`
    ctx.fillStyle = "rgba(150,175,195,0.5)"
    ctx.textAlign = "center"
    ctx.fillText(id, this.wx(mid.x), this.wy(mid.y) - 7)
    ctx.restore()
  }

  private drawCrossoverPoint() {
    // handled as a block already; nothing extra
  }

  private drawPoints(selected: Selection | null) {
    const eng = this.engine
    const ctx = this.ctx
    const refusePoint =
      eng.refusal != null && eng.time <= eng.refusal.flashUntil ? eng.refusal.pointId : null
    for (const def of Object.values(eng.layout.points)) {
      const rt = eng.points[def.id]
      // ease the blade travel so throws feel mechanical rather than linear
      const eased = rt.anim * rt.anim * (3 - 2 * rt.anim)
      const tip = {
        x: def.normalTip.x + (def.reverseTip.x - def.normalTip.x) * eased,
        y: def.normalTip.y + (def.reverseTip.y - def.normalTip.y) * eased,
      }
      const isSel = selected?.kind === "point" && selected.id === def.id
      const flashing = refusePoint === def.id && Math.sin(this.t * 16) > 0
      // blade
      ctx.save()
      ctx.lineWidth = (flashing ? 3 : 2.4) * this.scale
      ctx.lineCap = "round"
      ctx.strokeStyle = flashing
        ? "#ff3b30"
        : rt.moving
          ? "#ffd54a"
          : rt.state === "REVERSE"
            ? "#ff9d3a"
            : "#7fd3ff"
      if (rt.moving || flashing) {
        ctx.shadowBlur = flashing ? 14 : 10
        ctx.shadowColor = flashing ? "#ff3b30" : "#ffd54a"
      }
      ctx.beginPath()
      ctx.moveTo(this.wx(def.at.x), this.wy(def.at.y))
      ctx.lineTo(this.wx(tip.x), this.wy(tip.y))
      ctx.stroke()
      ctx.restore()

      // pivot marker
      ctx.fillStyle = flashing ? "#ff3b30" : rt.lockedBy ? "#ff5252" : "#9fb6c6"
      ctx.beginPath()
      ctx.arc(this.wx(def.at.x), this.wy(def.at.y), (isSel ? 4 : 2.6), 0, Math.PI * 2)
      ctx.fill()

      // id
      ctx.font = "8px ui-monospace, monospace"
      ctx.fillStyle = isSel ? "#e6f2ff" : "rgba(150,175,195,0.7)"
      ctx.textAlign = "center"
      ctx.fillText(def.id, this.wx(def.at.x), this.wy(def.at.y) + 16)
      if (rt.lockedBy) {
        ctx.fillStyle = "#ff8a8a"
        ctx.fillText("\u25A0", this.wx(def.at.x) + 12, this.wy(def.at.y) - 6)
      }
    }
  }

  private drawPlatforms(selected: Selection | null) {
    const eng = this.engine
    const ctx = this.ctx
    for (const plat of eng.layout.platforms) {
      const status = eng.platformStatus(plat.index)
      const x = this.wx(plat.xStart)
      const w = (plat.xEnd - plat.xStart) * this.scale
      const y = this.wy(plat.y)
      const ph = 15
      const isSel = selected?.kind === "platform" && selected.id === plat.id
      // platform body offset below the track
      const py = y + 8
      const col = PLATFORM_COLOR[status] ?? "#2a3644"
      ctx.save()
      ctx.fillStyle = eng.night ? shade(col, -0.15) : col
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
      // platform lights at night
      if (eng.night) {
        for (let i = 0; i < 8; i++) {
          const lx = x + (w * (i + 0.5)) / 8
          const grad = ctx.createRadialGradient(lx, py + ph / 2, 0, lx, py + ph / 2, 16)
          grad.addColorStop(0, "rgba(255,225,150,0.30)")
          grad.addColorStop(1, "rgba(255,225,150,0)")
          ctx.fillStyle = grad
          ctx.fillRect(lx - 16, py - 6, 32, ph + 12)
        }
      }
      // label
      ctx.font = "bold 9px ui-monospace, monospace"
      ctx.fillStyle = "#dbe7f0"
      ctx.textAlign = "left"
      ctx.fillText(`PF ${plat.index}${plat.isMain ? " (MAIN)" : ""}`, x + 6, py + 11)
      ctx.textAlign = "right"
      ctx.fillStyle = STATUS_TEXT[status] ?? "#9fb6c6"
      ctx.fillText(status, x + w - 6, py + 11)
      ctx.restore()
    }
  }

  private drawTrains(selected: Selection | null) {
    const eng = this.engine
    const ctx = this.ctx
    for (const tr of eng.trains) {
      const vehicles = tr.vehicles()
      const isSel = selected?.kind === "train" && selected.id === tr.id
      // shadow
      for (const v of vehicles) {
        ctx.save()
        ctx.translate(this.wx(v.x), this.wy(v.y) + 3)
        ctx.rotate(v.angle)
        ctx.fillStyle = "rgba(0,0,0,0.4)"
        const len = tr.cfg.vehicleLen * this.scale
        roundRect(ctx, -len / 2, -5, len, 10, 2)
        ctx.fill()
        ctx.restore()
      }
      // bodies (draw from tail to head)
      for (let i = vehicles.length - 1; i >= 0; i--) {
        const v = vehicles[i]
        ctx.save()
        ctx.translate(this.wx(v.x), this.wy(v.y))
        ctx.rotate(v.angle)
        const len = tr.cfg.vehicleLen * this.scale
        const hh = 5.2
        const bodyCol = v.kind === "loco" ? tr.cfg.locoColor : tr.cfg.coachColor
        ctx.fillStyle = bodyCol
        if (isSel) {
          ctx.shadowBlur = 14
          ctx.shadowColor = "#e6f2ff"
        }
        roundRect(ctx, -len / 2, -hh, len, hh * 2, 2)
        ctx.fill()
        ctx.shadowBlur = 0
        // roof stripe
        ctx.fillStyle = "rgba(255,255,255,0.12)"
        ctx.fillRect(-len / 2, -hh, len, 1.6)
        // windows
        const winCol = eng.night ? "#fff2c0" : "#bcd3e6"
        ctx.fillStyle = winCol
        if (eng.night) {
          ctx.shadowBlur = 6
          ctx.shadowColor = "#ffe6a0"
        }
        const wc = v.kind === "loco" ? 2 : 4
        for (let w = 0; w < wc; w++) {
          const wx = -len / 2 + 4 + (w * (len - 8)) / wc
          ctx.fillRect(wx, -2.4, (len - 8) / wc - 2, 3)
        }
        ctx.shadowBlur = 0
        ctx.restore()
      }
      // headlight + tail lamp on loco
      const loco = vehicles[0]
      if (loco) {
        const hx = this.wx(loco.x) + Math.cos(loco.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        const hy = this.wy(loco.y) + Math.sin(loco.angle) * tr.cfg.vehicleLen * this.scale * 0.5
        const beam = eng.night ? 70 : 34
        const grad = ctx.createRadialGradient(hx, hy, 0, hx, hy, beam)
        grad.addColorStop(0, eng.night ? "rgba(255,244,200,0.55)" : "rgba(255,244,200,0.25)")
        grad.addColorStop(1, "rgba(255,244,200,0)")
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(hx, hy, beam, 0, Math.PI * 2)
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
      // train number tag
      const head = tr.head()
      ctx.font = "bold 9px ui-monospace, monospace"
      ctx.fillStyle = tr.held ? "#ffb454" : tr.emergency ? "#ff5252" : "#dbe7f0"
      ctx.textAlign = "center"
      ctx.fillText(`${tr.number}`, this.wx(head.x), this.wy(head.y) - 12)
    }
  }

  private drawSignals(selected: Selection | null, hover: Selection | null) {
    const eng = this.engine
    const ctx = this.ctx
    for (const sig of Object.values(eng.layout.signals)) {
      const aspect = eng.signalAspect[sig.id]
      // track aspect changes to drive a short lamp warm-up transition
      const prev = this.sigState[sig.id]
      if (!prev || prev.aspect !== aspect) this.sigState[sig.id] = { aspect, changedAt: this.t }
      const warm = Math.min(1, (this.t - this.sigState[sig.id].changedAt) / 0.3)
      const isSel = selected?.kind === "signal" && selected.id === sig.id
      const isHover = hover?.kind === "signal" && hover.id === sig.id
      const x = this.wx(sig.at.x)
      const y = this.wy(sig.at.y)
      const facingLeft = Math.abs(sig.facingAngle - Math.PI) < 0.1
      const dir = facingLeft ? -1 : 1

      // post
      ctx.strokeStyle = "#3a4654"
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x, y + 12)
      ctx.stroke()

      // housing
      const hw = 8
      const hh = sig.kind === "distant" ? 12 : 18
      ctx.fillStyle = "#12181f"
      ctx.strokeStyle = isSel ? "#e6f2ff" : isHover ? "#9fb6c6" : "#2b3540"
      ctx.lineWidth = isSel ? 1.6 : 1
      roundRect(ctx, x + dir * 2, y - hh, dir > 0 ? hw : -hw, hh, 2)
      ctx.fill()
      ctx.stroke()

      // lamps
      const lamps: SignalAspect[] =
        sig.kind === "distant" ? ["YELLOW", "GREEN"] : ["RED", "YELLOW", "GREEN"]
      const cx = x + dir * (2 + hw / 2)
      lamps.forEach((lampColorKey, i) => {
        const ly = y - hh + 5 + i * ((hh - 6) / (lamps.length - 1 || 1))
        let lit = false
        if (aspect === "GREEN" && lampColorKey === "GREEN") lit = true
        else if (aspect === "RED" && lampColorKey === "RED") lit = true
        else if ((aspect === "YELLOW" || aspect === "DOUBLE_YELLOW") && lampColorKey === "YELLOW") lit = true
        // double yellow: light both yellow rows on home (approx via feather); keep single lit + feather
        const base = lampColorKey === "RED" ? "#3a1414" : lampColorKey === "YELLOW" ? "#3a3110" : "#0f3a20"
        const litCol =
          lampColorKey === "RED" ? "#ff3b30" : lampColorKey === "YELLOW" ? "#ffcc00" : "#22e06b"
        ctx.beginPath()
        ctx.fillStyle = lit ? litCol : base
        if (lit) {
          ctx.shadowBlur = (eng.night ? 18 : 10) * (0.3 + 0.7 * warm)
          ctx.shadowColor = litCol
          ctx.globalAlpha = 0.55 + 0.45 * warm
        }
        ctx.arc(cx, ly, 2.6, 0, Math.PI * 2)
        ctx.fill()
        ctx.globalAlpha = 1
        ctx.shadowBlur = 0
        // brief expanding ring the instant the lamp lights up
        if (lit && warm < 1) {
          ctx.strokeStyle = litCol
          ctx.globalAlpha = 1 - warm
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.arc(cx, ly, 2.6 + warm * 5, 0, Math.PI * 2)
          ctx.stroke()
          ctx.globalAlpha = 1
        }
      })

      // double yellow feather indicator
      if (aspect === "DOUBLE_YELLOW") {
        ctx.strokeStyle = "#ffcc00"
        ctx.lineWidth = 1.4
        ctx.shadowBlur = eng.night ? 10 : 4
        ctx.shadowColor = "#ffcc00"
        for (let f = 0; f < 3; f++) {
          ctx.beginPath()
          ctx.moveTo(cx + dir * 5, y - hh + 4 + f * 3)
          ctx.lineTo(cx + dir * 12, y - hh - 1 + f * 3)
          ctx.stroke()
        }
        ctx.shadowBlur = 0
      }

      // id
      ctx.font = "8px ui-monospace, monospace"
      ctx.fillStyle = isSel ? "#e6f2ff" : "rgba(150,175,195,0.75)"
      ctx.textAlign = facingLeft ? "left" : "right"
      ctx.fillText(sig.id, x + dir * 14, y + 6)
    }
  }

  private drawStationBoard() {
    const ctx = this.ctx
    const eng = this.engine
    const cx = this.cssW / 2
    const y = 8
    const text = "INTERLOCKING JUNCTION"
    ctx.save()
    ctx.font = "bold 13px ui-monospace, monospace"
    const w = ctx.measureText(text).width + 44
    // yellow IR board
    ctx.fillStyle = "#f2c200"
    roundRect(ctx, cx - w / 2, y, w, 24, 4)
    ctx.fill()
    ctx.strokeStyle = "#111"
    ctx.lineWidth = 2
    roundRect(ctx, cx - w / 2 + 3, y + 3, w - 6, 18, 3)
    ctx.stroke()
    ctx.fillStyle = "#111"
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(text, cx, y + 13)
    ctx.restore()
  }

  private drawRefusal() {
    const eng = this.engine
    if (!eng.refusal) return
    const remaining = eng.refusal.flashUntil - eng.time
    if (remaining <= 0) return
    const ctx = this.ctx
    const flash = Math.sin(eng.time * 12) > 0
    ctx.save()
    ctx.globalAlpha = 0.92
    ctx.fillStyle = flash ? "#7a1010" : "#4a0d0d"
    const w = 360
    const h = 54
    const x = this.cssW / 2 - w / 2
    const y = this.cssH - h - 16
    roundRect(ctx, x, y, w, h, 6)
    ctx.fill()
    ctx.strokeStyle = "#ff5252"
    ctx.lineWidth = 2
    roundRect(ctx, x, y, w, h, 6)
    ctx.stroke()
    ctx.fillStyle = "#ffd7d7"
    ctx.font = "bold 12px ui-monospace, monospace"
    ctx.textAlign = "center"
    ctx.fillText("INTERLOCKING REFUSAL", this.cssW / 2, y + 20)
    ctx.font = "11px ui-monospace, monospace"
    ctx.fillText(eng.refusal.reason, this.cssW / 2, y + 38)
    ctx.restore()
  }

  // -------------------------------------------------------------- hit testing
  pick(sx: number, sy: number): Selection | null {
    const eng = this.engine
    const w = this.screenToWorld(sx, sy)
    // signals
    for (const sig of Object.values(eng.layout.signals)) {
      if (dist(w, { x: sig.at.x, y: sig.at.y - 8 }) < 16) return { kind: "signal", id: sig.id }
    }
    // points
    for (const def of Object.values(eng.layout.points)) {
      if (dist(w, def.at) < 14) return { kind: "point", id: def.id }
    }
    // trains
    for (const tr of eng.trains) {
      for (const v of tr.vehicles()) {
        if (dist(w, { x: v.x, y: v.y }) < 16) return { kind: "train", id: tr.id }
      }
    }
    // platforms
    for (const plat of eng.layout.platforms) {
      if (w.x >= plat.xStart && w.x <= plat.xEnd && Math.abs(w.y - (plat.y + 8)) < 14) {
        return { kind: "platform", id: plat.id }
      }
    }
    // blocks (nearest polyline)
    let best: { id: string; d: number } | null = null
    for (const block of Object.values(eng.layout.blocks)) {
      const d = distToPoly(w, block.poly.pts)
      if (d < 8 && (!best || d < best.d)) best = { id: block.id, d }
    }
    if (best) return { kind: "block", id: best.id }
    return null
  }
}

// --------------------------------------------------------------------- utils
function cumOf(pts: Pt[]): number[] {
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]))
  return cum
}

function distToPoly(p: Pt, pts: Pt[]): number {
  let min = Infinity
  for (let i = 1; i < pts.length; i++) {
    min = Math.min(min, distToSeg(p, pts[i - 1], pts[i]))
  }
  return min
}
function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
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

function shade(hex: string, amt: number): string {
  const c = hex.replace("#", "")
  const n = parseInt(c, 16)
  let r = (n >> 16) & 255
  let g = (n >> 8) & 255
  let b = n & 255
  r = Math.max(0, Math.min(255, Math.round(r + r * amt)))
  g = Math.max(0, Math.min(255, Math.round(g + g * amt)))
  b = Math.max(0, Math.min(255, Math.round(b + b * amt)))
  return `rgb(${r},${g},${b})`
}

const PLATFORM_COLOR: Record<string, string> = {
  EMPTY: "#26313d",
  ARRIVING: "#2f5a86",
  BOARDING: "#8a6d1f",
  READY: "#1f6b52",
  DEPARTING: "#3f7f4f",
  OCCUPIED: "#7a3b2b",
  CLOSED: "#5a2530",
}
const STATUS_TEXT: Record<string, string> = {
  EMPTY: "#8aa0b2",
  ARRIVING: "#8fc2ff",
  BOARDING: "#ffe08a",
  READY: "#8affc6",
  DEPARTING: "#a6ffb0",
  OCCUPIED: "#ffb59a",
  CLOSED: "#ff9aa8",
}
