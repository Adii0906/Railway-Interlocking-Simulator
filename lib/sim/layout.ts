import { makePolyline, smoothLead, dist, type Pt } from "./geometry"
import type { Block, Layout, PlatformDef, PointDef, RouteDef, SignalDef, ThroughLine } from "./types"

// ---------------------------------------------------------------------------
// Station geometry constants (world coordinates)
// ---------------------------------------------------------------------------
const WORLD_W = 1600
const WORLD_H = 660

const Y_LADDER = 330 // running/ladder centre line
const PLAT_Y = [0, 150, 222, 294, 366, 438, 510] // 1-indexed
const PLAT_X_START = 500
const PLAT_X_END = 1100

const LADDER_LX = [0, 250, 292, 334, 376, 418, 460] // left ladder node x, 1-indexed
const LADDER_RX = [0, 1350, 1308, 1266, 1224, 1182, 1140] // right ladder node x

const PLAT_LEN_M = [0, 640, 620, 750, 750, 560, 540] // "platform length" metres for flavour
const PLAT_MAIN = [false, false, false, true, true, false, false] // P3/P4 are main lines

function p(x: number, y: number): Pt {
  return { x, y }
}

// ---------------------------------------------------------------------------
// Chain orientation: given per-block point arrays in travel order, flip each so
// it connects head-to-tail, producing one continuous centreline.
// ---------------------------------------------------------------------------
function orientChain(chains: Pt[][]): Pt[][] {
  const out: Pt[][] = []
  for (let i = 0; i < chains.length; i++) {
    const c = chains[i].slice()
    if (i === 0) {
      if (chains.length > 1) {
        const next = chains[1]
        const nEnds = [next[0], next[next.length - 1]]
        const cStart = c[0]
        const cEnd = c[c.length - 1]
        const dEnd = Math.min(dist(cEnd, nEnds[0]), dist(cEnd, nEnds[1]))
        const dStart = Math.min(dist(cStart, nEnds[0]), dist(cStart, nEnds[1]))
        if (dStart < dEnd) c.reverse()
      }
    } else {
      const prev = out[i - 1]
      const prevEnd = prev[prev.length - 1]
      if (dist(c[c.length - 1], prevEnd) < dist(c[0], prevEnd)) c.reverse()
    }
    out.push(c)
  }
  return out
}

function buildRoutePoly(orderedBlockIds: string[], blocks: Record<string, Block>) {
  const chains = orderedBlockIds.map((id) => blocks[id].poly.pts)
  const oriented = orientChain(chains)
  const allPts: Pt[] = []
  const ranges: { blockId: string; start: number; end: number }[] = []
  let cursor = 0
  oriented.forEach((pts, i) => {
    const len = makePolyline(pts).length
    const start = cursor
    const end = cursor + len
    ranges.push({ blockId: orderedBlockIds[i], start, end })
    cursor = end
    for (const pt of pts) {
      const last = allPts[allPts.length - 1]
      if (last && Math.abs(last.x - pt.x) < 0.001 && Math.abs(last.y - pt.y) < 0.001) continue
      allPts.push(pt)
    }
  })
  return { poly: makePolyline(allPts), ranges }
}

export function buildLayout(): Layout {
  const blocks: Record<string, Block> = {}
  const addBlock = (id: string, pts: Pt[], kind: Block["kind"]) => {
    blocks[id] = { id, poly: makePolyline(pts), kind }
  }

  // Left approach
  addBlock("AL1", [p(40, Y_LADDER), p(150, Y_LADDER)], "approach")
  addBlock("AL2", [p(150, Y_LADDER), p(LADDER_LX[1], Y_LADDER)], "approach")

  // Left ladder through blocks + diverging leads
  for (let i = 1; i <= 6; i++) {
    // lead from ladder node i up/down to platform i
    addBlock(`LEADL_${i}`, smoothLead(p(LADDER_LX[i], Y_LADDER), p(PLAT_X_START, PLAT_Y[i])), "lead")
    if (i <= 5) {
      addBlock(`THL_${i}`, [p(LADDER_LX[i], Y_LADDER), p(LADDER_LX[i + 1], Y_LADDER)], "throat")
    }
  }

  // Platforms
  for (let i = 1; i <= 6; i++) {
    addBlock(`PLAT_${i}`, [p(PLAT_X_START, PLAT_Y[i]), p(PLAT_X_END, PLAT_Y[i])], "platform")
  }

  // Right ladder leads + through blocks
  for (let i = 1; i <= 6; i++) {
    addBlock(`LEADR_${i}`, smoothLead(p(PLAT_X_END, PLAT_Y[i]), p(LADDER_RX[i], Y_LADDER)), "lead")
    if (i <= 5) {
      addBlock(`THR_${i}`, [p(LADDER_RX[i + 1], Y_LADDER), p(LADDER_RX[i], Y_LADDER)], "throat")
    }
  }

  // Right approach (exit)
  addBlock("AR2", [p(LADDER_RX[1], Y_LADDER), p(1450, Y_LADDER)], "approach")
  addBlock("AR1", [p(1450, Y_LADDER), p(1560, Y_LADDER)], "approach")

  // Crossover between the two main lines (P3 <-> P4), decorative + throwable
  addBlock("XOVER", smoothLead(p(820, PLAT_Y[3]), p(900, PLAT_Y[4])), "crossover")

  // ---------------------------------------------------------------------------
  // Points
  // ---------------------------------------------------------------------------
  const points: Record<string, PointDef> = {}
  for (let i = 1; i <= 6; i++) {
    // Left ladder point PL_i at ladder node
    points[`PL_${i}`] = {
      id: `PL_${i}`,
      at: p(LADDER_LX[i], Y_LADDER),
      normalTip: p(LADDER_LX[i] + 22, Y_LADDER),
      reverseTip: p(LADDER_LX[i] + 16, Y_LADDER + (PLAT_Y[i] < Y_LADDER ? -10 : 10)),
    }
    points[`PR_${i}`] = {
      id: `PR_${i}`,
      at: p(LADDER_RX[i], Y_LADDER),
      normalTip: p(LADDER_RX[i] - 22, Y_LADDER),
      reverseTip: p(LADDER_RX[i] - 16, Y_LADDER + (PLAT_Y[i] < Y_LADDER ? -10 : 10)),
    }
  }
  points["PX"] = {
    id: "PX",
    at: p(820, PLAT_Y[3]),
    normalTip: p(842, PLAT_Y[3]),
    reverseTip: p(838, PLAT_Y[3] + 12),
  }

  // ---------------------------------------------------------------------------
  // Signals
  // ---------------------------------------------------------------------------
  const signals: Record<string, SignalDef> = {}
  signals["DL"] = { id: "DL", at: p(90, Y_LADDER + 34), dir: "UP", kind: "distant", protects: "AL2", facingAngle: 0 }
  signals["HL"] = { id: "HL", at: p(232, Y_LADDER + 34), dir: "UP", kind: "home", protects: "AL2", facingAngle: 0 }
  for (let i = 1; i <= 6; i++) {
    signals[`SP${i}`] = {
      id: `SP${i}`,
      at: p(PLAT_X_END - 30, PLAT_Y[i] + 26),
      dir: "UP",
      kind: "starter",
      protects: `PLAT_${i}`,
      facingAngle: 0,
    }
  }
  signals["HR"] = { id: "HR", at: p(1370, Y_LADDER - 34), dir: "DOWN", kind: "home", protects: "AR2", facingAngle: Math.PI }
  signals["DR"] = { id: "DR", at: p(1520, Y_LADDER - 34), dir: "DOWN", kind: "distant", protects: "AR1", facingAngle: Math.PI }
  signals["CS1"] = { id: "CS1", at: p(770, PLAT_Y[3] - 24), dir: "UP", kind: "shunt", protects: "PLAT_3", facingAngle: 0 }
  signals["CS2"] = { id: "CS2", at: p(770, PLAT_Y[4] + 24), dir: "UP", kind: "shunt", protects: "PLAT_4", facingAngle: 0 }

  // ---------------------------------------------------------------------------
  // Platforms
  // ---------------------------------------------------------------------------
  const platforms: PlatformDef[] = []
  for (let i = 1; i <= 6; i++) {
    platforms.push({
      id: `P${i}`,
      index: i,
      blockId: `PLAT_${i}`,
      y: PLAT_Y[i],
      xStart: PLAT_X_START,
      xEnd: PLAT_X_END,
      lengthM: PLAT_LEN_M[i],
      isMain: PLAT_MAIN[i],
    })
  }

  // ---------------------------------------------------------------------------
  // Routes (arrival from left, departure to right)
  // ---------------------------------------------------------------------------
  const routes: Record<string, RouteDef> = {}

  for (let k = 1; k <= 6; k++) {
    // Arrival route: AL1, AL2, THL_1..THL_{k-1}, LEADL_k, PLAT_k
    const arrBlocks = ["AL1", "AL2"]
    const arrPoints: RouteDef["points"] = []
    for (let i = 1; i < k; i++) {
      arrBlocks.push(`THL_${i}`)
      arrPoints.push({ id: `PL_${i}`, state: "NORMAL" })
    }
    arrBlocks.push(`LEADL_${k}`, `PLAT_${k}`)
    arrPoints.push({ id: `PL_${k}`, state: "REVERSE" })
    const arrBuilt = buildRoutePoly(arrBlocks, blocks)
    const platRange = arrBuilt.ranges.find((r) => r.blockId === `PLAT_${k}`)!
    routes[`ARR_P${k}`] = {
      id: `ARR_P${k}`,
      kind: "ARR",
      platform: k,
      from: "HL",
      to: `SP${k}`,
      dir: "UP",
      blocks: arrBlocks,
      points: arrPoints,
      poly: arrBuilt.poly,
      ranges: arrBuilt.ranges,
      stopS: platRange.start + (platRange.end - platRange.start) * 0.62,
    }

    // Departure route: PLAT_k, LEADR_k, THR_{k-1}..THR_1, AR2, AR1
    const depBlocks = [`PLAT_${k}`, `LEADR_${k}`]
    const depPoints: RouteDef["points"] = [{ id: `PR_${k}`, state: "REVERSE" }]
    for (let i = k - 1; i >= 1; i--) {
      depBlocks.push(`THR_${i}`)
      depPoints.push({ id: `PR_${i}`, state: "NORMAL" })
    }
    depBlocks.push("AR2", "AR1")
    const depBuilt = buildRoutePoly(depBlocks, blocks)
    routes[`DEP_P${k}`] = {
      id: `DEP_P${k}`,
      kind: "DEP",
      platform: k,
      from: `SP${k}`,
      to: "DR",
      dir: "UP",
      blocks: depBlocks,
      points: depPoints,
      poly: depBuilt.poly,
      ranges: depBuilt.ranges,
    }
  }

  // ---------------------------------------------------------------------------
  // Through / running lines (independent of platform interlocking).
  // AI passenger + freight services loop continuously on these to keep the
  // station busy. UP = rightbound (top), DN = leftbound (bottom).
  // ---------------------------------------------------------------------------
  const THRU_UP_Y = 92
  const THRU_DN_Y = 604
  const throughLines: ThroughLine[] = [
    {
      id: "UP_MAIN",
      dir: "UP",
      y: THRU_UP_Y,
      poly: makePolyline([p(-260, THRU_UP_Y), p(WORLD_W + 260, THRU_UP_Y)]),
      label: "UP THROUGH LINE",
    },
    {
      id: "DN_MAIN",
      dir: "DOWN",
      y: THRU_DN_Y,
      poly: makePolyline([p(WORLD_W + 260, THRU_DN_Y), p(-260, THRU_DN_Y)]),
      label: "DN THROUGH LINE",
    },
  ]

  return {
    worldW: WORLD_W,
    worldH: WORLD_H,
    blocks,
    points,
    signals,
    platforms,
    routes,
    throughLines,
    stationName: "Railway Interlocking Simulation Jn",
  }
}
