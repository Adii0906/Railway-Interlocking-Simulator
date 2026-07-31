// Geometry helpers for the simulation engine.
// A "polyline" is an ordered list of points describing a track centerline.
// We precompute cumulative arc-length so trains can be positioned by distance.

export interface Pt {
  x: number
  y: number
}

export interface Polyline {
  pts: Pt[]
  // cumulative distance at each point (cum[0] === 0)
  cum: number[]
  length: number
}

export function dist(a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  return Math.sqrt(dx * dx + dy * dy)
}

export function makePolyline(pts: Pt[]): Polyline {
  const cum: number[] = [0]
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]))
  }
  return { pts, cum, length: cum[cum.length - 1] }
}

// Cubic-ish smooth lead between two points, used for diverging turnouts.
// Produces an S-curve that starts and ends horizontal (matching straight track).
export function smoothLead(a: Pt, b: Pt, samples = 14): Pt[] {
  const pts: Pt[] = []
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    // smoothstep easing for the vertical transition
    const e = t * t * (3 - 2 * t)
    pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * e })
  }
  return pts
}

// Position + heading angle at a given arc-length along a polyline.
export function sampleAt(pl: Polyline, s: number): { x: number; y: number; angle: number } {
  const { pts, cum, length } = pl
  if (s <= 0) {
    const a = pts[0]
    const b = pts[1] ?? pts[0]
    return { x: a.x, y: a.y, angle: Math.atan2(b.y - a.y, b.x - a.x) }
  }
  if (s >= length) {
    const a = pts[pts.length - 2] ?? pts[pts.length - 1]
    const b = pts[pts.length - 1]
    return { x: b.x, y: b.y, angle: Math.atan2(b.y - a.y, b.x - a.x) }
  }
  // binary search for segment
  let lo = 0
  let hi = cum.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (cum[mid] <= s) lo = mid
    else hi = mid
  }
  const a = pts[lo]
  const b = pts[hi]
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
    if (!current) {
      oriented.push({ blockId: chain[i], rev: false })
      continue
    }
    const headFwd = headPoint(current.poly.pts, false)
    const headRev = headPoint(current.poly.pts, true)
    const dFwd = (tail.x - headFwd.x) ** 2 + (tail.y - headFwd.y) ** 2
    const dRev = (tail.x - headRev.x) ** 2 + (tail.y - headRev.y) ** 2
    oriented.push({ blockId: chain[i], rev: dRev < dFwd })
  }
  return oriented
}

