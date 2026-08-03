// Geometry helpers for the simulation engine.
// A "polyline" is an ordered list of points describing a track centerline.
// We precompute cumulative arc-length so trains can be positioned by distance.

export interface Pt { x: number; y: number }

export interface Polyline {
  pts: Pt[]
  cum: number[]
  length: number
}

export function dist(a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y
  return Math.sqrt(dx * dx + dy * dy)
}

export function makePolyline(pts: Pt[]): Polyline {
  const cum: number[] = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]))
  return { pts, cum, length: cum[cum.length - 1] }
}

// ─── LADDER TURNOUT GEOMETRY ──────────────────────────────────────────────────
//
// Every diverge/converge uses a strict 3-segment pattern:
//   1. Horizontal approach at fromY
//   2. Short angled segment (max 12 deg) spanning `spread` px horizontally
//   3. Horizontal continuation at toY
//
// MAX_ANGLE_DEG = 12° means: for a vertical delta dy,
//   spread = dy / tan(12°) = dy / 0.2126  → we clamp to [30, 60] px
//
// This guarantees no diagonal spans more than 60 px horizontal.
// ─────────────────────────────────────────────────────────────────────────────

const TAN_12 = Math.tan((12 * Math.PI) / 180) // ≈ 0.2126

/**
 * Build a 3-segment ladder rung:
 *   fromX  → fromX + spread  (horizontal at fromY)
 *   angle segment (fromX + spread → fromX + spread + spread) (diagonal)
 *   fromX + spread + spread → (end of straight at toY)
 *
 * The angled middle segment goes from (x1, fromY) to (x2, toY).
 * spread = clamp( |dy| / TAN_12, 30, 60 )
 *
 * Returns: array of 4 Pt forming the rung polyline.
 * The caller is responsible for horizontal segments before/after.
 */
export function ladderRung(fromX: number, fromY: number, toY: number): {
  pts: Pt[]
  spread: number    // horizontal span of the angled segment
  endX: number      // x where horizontal continuation starts at toY
} {
  const dy = Math.abs(toY - fromY)
  const spread = Math.min(60, Math.max(30, Math.round(dy / TAN_12)))
  const x1 = fromX
  const x2 = fromX + spread
  return {
    pts: [
      { x: x1, y: fromY },
      { x: x2, y: toY },
    ],
    spread,
    endX: x2,
  }
}

/**
 * Build a full ladder turnout track segment from mainY diverging to targetY.
 *
 * Used for platform fan and yard sidings.
 *
 * @param approachX  - x where the track is already horizontal at mainY
 * @param mainY      - y of the main (through) track
 * @param targetY    - y of the diverging track
 * @param direction  - +1 = left-to-right (UP trains), -1 = right-to-left (DN trains)
 * @returns 4-point polyline: approach → angle start → angle end → horizontal at targetY
 */
export function ladderDiverge(
  approachX: number,
  mainY: number,
  targetY: number,
  direction: 1 | -1 = 1,
): Pt[] {
  if (mainY === targetY) return [{ x: approachX, y: mainY }]
  const dy = Math.abs(targetY - mainY)
  const spread = Math.min(60, Math.max(30, Math.round(dy / TAN_12)))
  if (direction === 1) {
    return [
      { x: approachX,          y: mainY   },
      { x: approachX + spread, y: targetY },
    ]
  } else {
    return [
      { x: approachX,          y: mainY   },
      { x: approachX - spread, y: targetY },
    ]
  }
}

/**
 * Build a complete 3-segment platform ladder rung track:
 * [straight at mainY from x=stationStart to switchX] +
 * [angled from switchX,mainY to switchX+spread,targetY] +
 * [straight at targetY from switchX+spread to stationEnd]
 *
 * stationStart = 480, stationEnd = 1200 for platforms
 */
export function platformTrack(
  stationStart: number,
  stationEnd: number,
  switchX: number,
  mainY: number,
  targetY: number,
): Pt[] {
  if (mainY === targetY) {
    return [{ x: stationStart, y: mainY }, { x: stationEnd, y: mainY }]
  }
  const dy = Math.abs(targetY - mainY)
  const spread = Math.min(60, Math.max(30, Math.round(dy / TAN_12)))
  return [
    { x: stationStart,         y: mainY   },
    { x: switchX,              y: mainY   },
    { x: switchX + spread,     y: targetY },
    { x: stationEnd,           y: targetY },
  ]
}

/**
 * Build a crossover: two short angled segments between mainY and dnMainY,
 * crossing at a given x range.
 * Returns pts for ONE crossover leg.
 */
export function crossoverLeg(x1: number, fromY: number, toY: number): Pt[] {
  const dy = Math.abs(toY - fromY)
  const spread = Math.min(60, Math.max(40, Math.round(dy / TAN_12)))
  return [
    { x: x1,            y: fromY },
    { x: x1 + spread,   y: toY   },
  ]
}

/**
 * Build a yard siding track that diverges off a lead track.
 * lead runs horizontally at leadY.
 * Siding diverges at ladderX down (or up) to sidingY, then runs straight to endX.
 */
export function yardSidingTrack(
  ladderX: number,
  leadY: number,
  sidingY: number,
  sidingEndX: number,
): Pt[] {
  const dy = Math.abs(sidingY - leadY)
  const spread = Math.min(60, Math.max(30, Math.round(dy / TAN_12)))
  return [
    { x: ladderX,          y: leadY   },
    { x: ladderX + spread, y: sidingY },
    { x: sidingEndX,       y: sidingY },
  ]
}

// ─── Position + heading angle at arc-length along polyline ───────────────────
export function sampleAt(pl: Polyline, s: number): { x: number; y: number; angle: number } {
  const { pts, cum, length } = pl
  if (pts.length === 0) return { x: 0, y: 0, angle: 0 }
  if (s <= 0) {
    const a = pts[0], b = pts[1] ?? pts[0]
    return { x: a.x, y: a.y, angle: Math.atan2(b.y - a.y, b.x - a.x) }
  }
  if (s >= length) {
    const a = pts[pts.length - 2] ?? pts[pts.length - 1]
    const b = pts[pts.length - 1]
    return { x: b.x, y: b.y, angle: Math.atan2(b.y - a.y, b.x - a.x) }
  }
  let lo = 0, hi = cum.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (cum[mid] <= s) lo = mid; else hi = mid
  }
  const a = pts[lo], b = pts[hi]
  const segLen = cum[hi] - cum[lo] || 1
  const t = (s - cum[lo]) / segLen
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  }
}

export function concatPolylines(parts: Pt[][]): Pt[] {
  const out: Pt[] = []
  for (const part of parts) {
    for (const p of part) {
      const last = out[out.length - 1]
      if (last && Math.abs(last.x - p.x) < 0.001 && Math.abs(last.y - p.y) < 0.001) continue
      out.push(p)
    }
  }
  return out
}

// Legacy smoothLead — kept for any remaining callers
export function smoothLead(a: Pt, b: Pt, samples = 14): Pt[] {
  const pts: Pt[] = []
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const e = t * t * (3 - 2 * t)
    pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * e })
  }
  return pts
}

interface BlockLike { poly: { pts: Pt[] } }
export function orientChain<T extends BlockLike>(chain: string[], blocks: Record<string, T>): { blockId: string; rev: boolean }[] {
  const oriented: { blockId: string; rev: boolean }[] = []
  if (chain.length === 0) return oriented
  oriented.push({ blockId: chain[0], rev: false })
  const tailPoint = (o: { blockId: string; rev: boolean }): Pt => {
    const poly = blocks[o.blockId].poly.pts
    return o.rev ? poly[0] : poly[poly.length - 1]
  }
  const headPoint = (poly: Pt[], rev: boolean): Pt => (rev ? poly[poly.length - 1] : poly[0])
  for (let i = 1; i < chain.length; i++) {
    const prev = oriented[i - 1]
    const tail = tailPoint(prev)
    const current = blocks[chain[i]]
    if (!current) { oriented.push({ blockId: chain[i], rev: false }); continue }
    const headFwd = headPoint(current.poly.pts, false)
    const headRev = headPoint(current.poly.pts, true)
    const dFwd = (tail.x - headFwd.x) ** 2 + (tail.y - headFwd.y) ** 2
    const dRev = (tail.x - headRev.x) ** 2 + (tail.y - headRev.y) ** 2
    oriented.push({ blockId: chain[i], rev: dRev < dFwd })
  }
  return oriented
}
