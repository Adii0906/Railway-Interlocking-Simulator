export interface Pt { x: number; y: number }

/** Track centreline with cumulative arc length, so a train can be placed by distance. */
export interface Polyline {
  pts: Pt[]
  cum: number[]
  length: number
}

export function dist(a: Pt, b: Pt): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

export function makePolyline(pts: Pt[]): Polyline {
  const cum: number[] = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]))
  return { pts, cum, length: cum[cum.length - 1] }
}

/** Position and heading at arc length s, measured from the left-hand end. */
export function sampleAt(pl: Polyline, s: number): { x: number; y: number; angle: number } {
  const { pts, cum, length } = pl
  const d = Math.max(0, Math.min(length, s))
  let lo = 0
  let hi = cum.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (cum[mid] <= d) lo = mid
    else hi = mid
  }
  const a = pts[lo]
  const b = pts[hi]
  const t = (d - cum[lo]) / (cum[hi] - cum[lo] || 1)
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  }
}

/** Turnout curve between two parallel tracks: leaves and joins tangentially. */
export function turnoutCurve(from: Pt, to: Pt, samples = 24): Pt[] {
  const reach = (to.x - from.x) * 0.36
  const c1 = { x: from.x + reach, y: from.y }
  const c2 = { x: to.x - reach, y: to.y }
  const pts: Pt[] = []
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const u = 1 - t
    pts.push({
      x: u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * to.x,
      y: u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * to.y,
    })
  }
  return pts
}

export function distToPoly(p: Pt, pts: Pt[]): number {
  let min = Infinity
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)))
    min = Math.min(min, dist(p, { x: a.x + t * dx, y: a.y + t * dy }))
  }
  return min
}
