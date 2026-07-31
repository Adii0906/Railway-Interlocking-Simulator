import type { Block, PointDef, SignalDef, PlatformDef, Layout, RouteDef } from "./types"
import type { Pt } from "./geometry"
import { makePolyline, orientChain, smoothLead } from "./geometry"

export function buildLayout(): Layout {
  const W = 2600
  const UP_MAIN_Y = 240
  const DN_MAIN_Y = 480
  const PLAT_Y = [0, 110, 165, 240, 480, 545, 600]
  const PLAT_LEN_M = [0, 290, 290, 320, 320, 290, 290]
  const PLAT_MAIN = [false, false, false, true, true, false, false]
  const PLAT_X_START = 760
  const PLAT_X_END = 1320

  // Left ladder progressive divergence points
  const LX = {
    UP_A: 340,
    UP_B: 430,
    DN_A: 360,
    DN_B: 450,
    CROSS: 520,
  }
  // Right ladder progressive convergence points (mirrored)
  const RX = {
    UP_A: 2060,
    UP_B: 1970,
    DN_A: 2040,
    DN_B: 1950,
    CROSS: 1880,
  }

  const p = (x: number, y: number): Pt => ({ x, y })

  const addBlock = (
    id: string,
    pts: Pt[],
    kind: Block["kind"],
    extra?: Partial<Block>,
  ) => {
    blocks[id] = { id, poly: makePolyline(pts), length: 0, kind, occupied: false, lockedBy: null, ...extra }
  }

  const buildRoutePoly = (chain: string[], blocks: Record<string, Block>) => {
    const oriented = orientChain(chain, blocks)
    const ranges = [] as { blockId: string; start: number; end: number }[]
    let s = 0
    const pts: Pt[] = []
    for (const step of oriented) {
      const seg = blocks[step.blockId].poly
      const start = s
      for (let i = 0; i < seg.pts.length - 1; i++) {
        const a = seg.pts[step.rev ? seg.pts.length - 1 - i : i]
        const b = seg.pts[step.rev ? seg.pts.length - 2 - i : i + 1]
        const last = pts[pts.length - 1]
        if (last && Math.abs(last.x - a.x) < 0.001 && Math.abs(last.y - a.y) < 0.001) {
          // no-op
        } else {
          pts.push({ ...a })
          s += last ? Math.hypot(a.x - last.x, a.y - last.y) : 0
        }
        pts.push({ ...b })
        s += Math.hypot(b.x - a.x, b.y - a.y)
      }
      ranges.push({ blockId: step.blockId, start, end: s })
    }
    return { poly: makePolyline(pts), ranges }
  }

  const blocks: Record<string, Block> = {}

  // ============ APPROACHES ============
  addBlock("AL_UP1", [p(40, UP_MAIN_Y), p(220, UP_MAIN_Y)], "approach")
  addBlock("AL_UP2", [p(220, UP_MAIN_Y), p(LX.UP_A, UP_MAIN_Y)], "approach")

  addBlock("AL_DN1", [p(40, DN_MAIN_Y), p(220, DN_MAIN_Y)], "approach")
  addBlock("AL_DN2", [p(220, DN_MAIN_Y), p(LX.DN_A, DN_MAIN_Y)], "approach")

  addBlock("AR_UP1", [p(RX.UP_A, UP_MAIN_Y), p(2380, UP_MAIN_Y)], "approach")
  addBlock("AR_UP2", [p(2380, UP_MAIN_Y), p(2560, UP_MAIN_Y)], "approach")

  addBlock("AR_DN1", [p(RX.DN_A, DN_MAIN_Y), p(2380, DN_MAIN_Y)], "approach")
  addBlock("AR_DN2", [p(2380, DN_MAIN_Y), p(2560, DN_MAIN_Y)], "approach")

  // ============ LEFT THROAT: UP MAIN LADDER (UP → P3/P2/P1) ============
  // PU_A NORMAL → straight through (UP main continues, becomes P3 main line lead)
  // PU_A REVERSE → diverge up to mid-ladder y = (165+240)/2 = 200 for P2 line
  // PU_B NORMAL → along mid-ladder to P2 lead
  // PU_B REVERSE → diverge further up to P1
  addBlock("U_TH_A", [p(LX.UP_A, UP_MAIN_Y), p(LX.UP_B, UP_MAIN_Y)], "throat")
  addBlock("U_MID_A", smoothLead(p(LX.UP_A, UP_MAIN_Y), p(LX.UP_B, PLAT_Y[2])), "lead") // diverge for mid-level P2 heading
  addBlock("U_TH_B", [p(LX.UP_B, PLAT_Y[2]), p(LX.CROSS, PLAT_Y[2])], "throat")
  addBlock("U_L_P2", smoothLead(p(LX.UP_B, PLAT_Y[2]), p(PLAT_X_START, PLAT_Y[2])), "lead") // P2 (index 2)
  addBlock("U_L_P1", smoothLead(p(LX.UP_B, PLAT_Y[2]), p(PLAT_X_START, PLAT_Y[1])), "lead") // diverge further up P1
  addBlock("U_L_P3", smoothLead(p(LX.CROSS, UP_MAIN_Y), p(PLAT_X_START, PLAT_Y[3])), "lead") // P3 straight off main (index3)
  addBlock("U_TH_C", [p(LX.UP_B, UP_MAIN_Y), p(LX.CROSS, UP_MAIN_Y)], "throat")

  // ============ LEFT THROAT: DN MAIN LADDER (DN exit left via DN main → P4/P5/P6) ============
  // PD_A NORMAL → along DN main y=480 → through to P4
  // PD_A REVERSE → diverge down to mid-ladder y=(480+545)/2
  addBlock("D_TH_A", [p(LX.DN_A, DN_MAIN_Y), p(LX.DN_B, DN_MAIN_Y)], "throat")
  addBlock("D_MID_A", smoothLead(p(LX.DN_A, DN_MAIN_Y), p(LX.DN_B, PLAT_Y[5])), "lead") // diverge for P5/P6 heading
  addBlock("D_TH_B", [p(LX.DN_B, PLAT_Y[5]), p(LX.CROSS, PLAT_Y[5])], "throat")
  addBlock("D_L_P5", smoothLead(p(LX.DN_B, PLAT_Y[5]), p(PLAT_X_START, PLAT_Y[5])), "lead") // P5
  addBlock("D_L_P6", smoothLead(p(LX.DN_B, PLAT_Y[5]), p(PLAT_X_START, PLAT_Y[6])), "lead") // P6 diverge lower
  addBlock("D_L_P4", smoothLead(p(LX.CROSS, DN_MAIN_Y), p(PLAT_X_START, PLAT_Y[4])), "lead") // P4 straight off DN main
  addBlock("D_TH_C", [p(LX.DN_B, DN_MAIN_Y), p(LX.CROSS, DN_MAIN_Y)], "throat")

  // ============ SCISSORS CROSSOVER (bridge UP ladder ↔ DN ladder at CROSS x=LXX) ============
  // Only ONE crossover leg at a time — single bridge: y=240 down to y=480, allows:
  // UP arrive → continue past U_TH_C → descend crossover → reach D_TH_B then continue to P4/P5/P6
  // DN arrive (RIGHT) → exit left via DN main, or go up crossover to reach P3/P2/P1
  // We need two one-way crossover segments to form a scissors actually:
  addBlock("XOVER_U2D", smoothLead(p(LX.CROSS, UP_MAIN_Y), p(LX.CROSS + 80, DN_MAIN_Y)), "crossover")
  addBlock("XOVER_D2U", smoothLead(p(LX.CROSS + 80, DN_MAIN_Y), p(LX.CROSS, UP_MAIN_Y)), "crossover")

  // ============ PLATFORMS ============
  for (let i = 1; i <= 6; i++) {
    addBlock(`PLAT_${i}`, [p(PLAT_X_START, PLAT_Y[i]), p(PLAT_X_END, PLAT_Y[i])], "platform")
  }

  // ============ RIGHT THROAT: UP MAIN LADDER convergence mirror ============
  addBlock("R_U_P3", smoothLead(p(PLAT_X_END, PLAT_Y[3]), p(RX.CROSS, UP_MAIN_Y)), "lead")
  addBlock("R_U_TH_C", [p(RX.CROSS, UP_MAIN_Y), p(RX.UP_B, UP_MAIN_Y)], "throat")
  addBlock("R_U_P2", smoothLead(p(PLAT_X_END, PLAT_Y[2]), p(RX.UP_B, PLAT_Y[2])), "lead")
  addBlock("R_U_MID", smoothLead(p(RX.UP_B, PLAT_Y[2]), p(RX.UP_A, UP_MAIN_Y)), "lead")
  addBlock("R_U_TH_A", [p(RX.UP_B, UP_MAIN_Y), p(RX.UP_A, UP_MAIN_Y)], "throat")
  addBlock("R_U_P1", smoothLead(p(PLAT_X_END, PLAT_Y[1]), p(RX.UP_B, PLAT_Y[2])), "lead")

  // ============ RIGHT THROAT: DN MAIN LADDER convergence mirror ============
  addBlock("R_D_P4", smoothLead(p(PLAT_X_END, PLAT_Y[4]), p(RX.CROSS, DN_MAIN_Y)), "lead")
  addBlock("R_D_TH_C", [p(RX.CROSS, DN_MAIN_Y), p(RX.DN_B, DN_MAIN_Y)], "throat")
  addBlock("R_D_P5", smoothLead(p(PLAT_X_END, PLAT_Y[5]), p(RX.DN_B, PLAT_Y[5])), "lead")
  addBlock("R_D_MID", smoothLead(p(RX.DN_B, PLAT_Y[5]), p(RX.DN_A, DN_MAIN_Y)), "lead")
  addBlock("R_D_TH_A", [p(RX.DN_B, DN_MAIN_Y), p(RX.DN_A, DN_MAIN_Y)], "throat")
  addBlock("R_D_P6", smoothLead(p(PLAT_X_END, PLAT_Y[6]), p(RX.DN_B, PLAT_Y[5])), "lead")

  // Right side crossover mirror:
  addBlock("R_XOVER_U2D", smoothLead(p(RX.CROSS, UP_MAIN_Y), p(RX.CROSS - 80, DN_MAIN_Y)), "crossover")
  addBlock("R_XOVER_D2U", smoothLead(p(RX.CROSS - 80, DN_MAIN_Y), p(RX.CROSS, UP_MAIN_Y)), "crossover")

  // Up main bypass segment (for THRU expresses skipping the station — between RX.CROSS-80 and LX.CROSS+80 on top y)
  addBlock("THRU_UP", [p(LX.CROSS + 80, UP_MAIN_Y), p(RX.CROSS - 80, UP_MAIN_Y)], "mainline")
  addBlock("THRU_DN", [p(RX.CROSS - 80, DN_MAIN_Y), p(LX.CROSS + 80, DN_MAIN_Y)], "mainline")

  // =============== POINTS ===============
  const points: Record<string, PointDef> = {}

  // UP side LEFT (diverging eastbound)
  points["PU_A"] = {
    id: "PU_A", at: p(LX.UP_A, UP_MAIN_Y),
    normalTip: p(LX.UP_A + 28, UP_MAIN_Y),    // straight: U_TH_A → continues UP main spine (P3)
    reverseTip: p(LX.UP_A + 22, UP_MAIN_Y - 10),// diverge: U_MID_A mid-ladder (P2/P1)
    state: "NORMAL", moving: false, lockedBy: null,
  }
  // Single point at mid-ladder (y=165): NORMAL = continue straight east onto P2 platform lead; REVERSE = split up to P1
  points["PU_B"] = {
    id: "PU_B", at: p(LX.UP_B, PLAT_Y[2]),
    normalTip: p(LX.UP_B + 28, PLAT_Y[2]),    // NORMAL → straight east onto U_L_P2
    reverseTip: p(LX.UP_B + 22, PLAT_Y[2] - 12), // REVERSE → diverge up to U_L_P1
    state: "NORMAL", moving: false, lockedBy: null,
  }
  // Crossover entry on UP main at LX.CROSS: NORMAL → straight onto P3 lead/THRU; REVERSE → crossover down to DN
  points["PU_X"] = {
    id: "PU_X", at: p(LX.CROSS, UP_MAIN_Y),
    normalTip: p(LX.CROSS + 28, UP_MAIN_Y),
    reverseTip: p(LX.CROSS + 20, UP_MAIN_Y + 12),
    state: "NORMAL", moving: false, lockedBy: null,
  }

  // DN side LEFT:
  points["PD_A"] = {
    id: "PD_A", at: p(LX.DN_A, DN_MAIN_Y),
    normalTip: p(LX.DN_A + 28, DN_MAIN_Y),     // straight DN main → P4 spine
    reverseTip: p(LX.DN_A + 22, DN_MAIN_Y + 10),// diverge down mid-ladder for P5/P6
    state: "NORMAL", moving: false, lockedBy: null,
  }
  points["PD_B"] = {
    id: "PD_B", at: p(LX.DN_B, PLAT_Y[5]),
    normalTip: p(LX.DN_B + 28, PLAT_Y[5]),     // NORMAL straight east onto D_L_P5
    reverseTip: p(LX.DN_B + 22, PLAT_Y[5] + 12),// REVERSE diverge down to D_L_P6
    state: "NORMAL", moving: false, lockedBy: null,
  }
  points["PD_X"] = {
    id: "PD_X", at: p(LX.CROSS + 80, DN_MAIN_Y),
    normalTip: p(LX.CROSS + 80 + 28, DN_MAIN_Y), // THRU_DN
    reverseTip: p(LX.CROSS + 80 - 20, DN_MAIN_Y - 12),
    state: "NORMAL", moving: false, lockedBy: null,
  }

  // ============ RIGHT side points (mirrored, consolidated) ============
  points["RU_B"] = {
    id: "RU_B", at: p(RX.UP_B, PLAT_Y[2]),
    normalTip: p(RX.UP_B - 28, PLAT_Y[2]),      // NORMAL (coming east→west) from R_U_P2 converge west straight onto mid ladder
    reverseTip: p(RX.UP_B - 22, PLAT_Y[2] - 12), // REVERSE from R_U_P1 converge up
    state: "NORMAL", moving: false, lockedBy: null,
  }
  points["RU_A"] = {
    id: "RU_A", at: p(RX.UP_A, UP_MAIN_Y),
    normalTip: p(RX.UP_A - 28, UP_MAIN_Y),       // straight west along UP main mainline (from P3/THRU direction)
    reverseTip: p(RX.UP_A - 22, UP_MAIN_Y - 10), // converge R_U_MID from mid-ladder (coming from P1/P2)
    state: "NORMAL", moving: false, lockedBy: null,
  }
  points["RU_X"] = {
    id: "RU_X", at: p(RX.CROSS, UP_MAIN_Y),
    normalTip: p(RX.CROSS - 28, UP_MAIN_Y),      // from R_U_P3 / THRU onto main continue
    reverseTip: p(RX.CROSS - 20, UP_MAIN_Y + 12),// R_XOVER (cross)
    state: "NORMAL", moving: false, lockedBy: null,
  }

  points["RD_B"] = {
    id: "RD_B", at: p(RX.DN_B, PLAT_Y[5]),
    normalTip: p(RX.DN_B - 28, PLAT_Y[5]),       // from R_D_P5 straight onto DN mid ladder west
    reverseTip: p(RX.DN_B - 22, PLAT_Y[5] + 12), // from R_D_P6 converge down
    state: "NORMAL", moving: false, lockedBy: null,
  }
  points["RD_A"] = {
    id: "RD_A", at: p(RX.DN_A, DN_MAIN_Y),
    normalTip: p(RX.DN_A - 28, DN_MAIN_Y),       // along DN main mainline straight
    reverseTip: p(RX.DN_A - 22, DN_MAIN_Y + 10), // R_D_MID mid ladder converge
    state: "NORMAL", moving: false, lockedBy: null,
  }
  points["RD_X"] = {
    id: "RD_X", at: p(RX.CROSS - 80, DN_MAIN_Y),
    normalTip: p(RX.CROSS - 80 + 28, DN_MAIN_Y), // THRU straight
    reverseTip: p(RX.CROSS - 80 + 20, DN_MAIN_Y - 12), // R_XOVER_D2U
    state: "NORMAL", moving: false, lockedBy: null,
  }

  // =============== SIGNALS (mimic panel reference naming) ===============
  const signals: Record<string, SignalDef> = {}

  // Distant + Home pair on UP direction (left entry from West)
  signals["DL_UP"] = { id: "DL_UP", at: p(100, UP_MAIN_Y - 34), dir: "UP", kind: "distant", protects: "AL_UP2", facingAngle: 0 }
  signals["HL_UP"] = { id: "HL_UP", at: p(260, UP_MAIN_Y - 34), dir: "UP", kind: "home", protects: "AL_UP2", facingAngle: 0 }

  // Distant + Home pair on DN direction (right entry from East)
  signals["DL_DN"] = { id: "DL_DN", at: p(2050, DN_MAIN_Y + 34), dir: "DOWN", kind: "distant", protects: "AR_DN1", facingAngle: Math.PI }
  signals["HL_DN"] = { id: "HL_DN", at: p(2200, DN_MAIN_Y + 34), dir: "DOWN", kind: "home", protects: "AR_DN2", facingAngle: Math.PI }

  // Platform IN signals (left end, approach to platform, UP direction entry)
  for (let i = 1; i <= 6; i++) {
    signals[`P${i}_IN`] = {
      id: `P${i}_IN`,
      at: p(PLAT_X_START - 40, PLAT_Y[i] - 26),
      dir: "UP",
      kind: "starter",
      protects: `PLAT_${i}`,
      facingAngle: 0,
    }
  }
  // Platform OUT signals (right end, after platform, for UP departures)
  for (let i = 1; i <= 6; i++) {
    signals[`P${i}_OUT`] = {
      id: `P${i}_OUT`,
      at: p(PLAT_X_END + 40, PLAT_Y[i] - 26),
      dir: "UP",
      kind: "starter",
      protects: `PLAT_${i}`,
      facingAngle: 0,
    }
  }

  // Exit signals: UP_OUT_1 (on UP main right end) and DN_IN_1 (on DN main left end, for LEFT exit direction departures)
  signals["XR_UP"] = { id: "XR_UP", at: p(2420, UP_MAIN_Y - 34), dir: "UP", kind: "home", protects: "AR_UP2", facingAngle: 0 }
  signals["XR_DN"] = { id: "XR_DN", at: p(300, DN_MAIN_Y + 34), dir: "DOWN", kind: "home", protects: "AL_DN2", facingAngle: Math.PI }

  // =============== PLATFORMS ===============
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

  // =============== ROUTES ===============
  const routes: Record<string, RouteDef> = {}

  // Helper: upArrivalBlocks(k): returns [AL_UP1, AL_UP2, ..., PLAT_k]
  function upArrival(k: number): { blocks: string[]; points: RouteDef["points"] } {
    if (k === 1) {
      return {
        blocks: ["AL_UP1", "AL_UP2", "U_MID_A", "U_L_P1", "PLAT_1"],
        points: [
          { id: "PU_A", state: "REVERSE" }, // diverge to U_MID_A mid-ladder
          { id: "PU_B", state: "REVERSE" }, // diverge up for P1 off mid ladder
        ],
      }
    }
    if (k === 2) {
      return {
        blocks: ["AL_UP1", "AL_UP2", "U_MID_A", "U_L_P2", "PLAT_2"],
        points: [
          { id: "PU_A", state: "REVERSE" },
          { id: "PU_B", state: "NORMAL" }, // straight along mid to P2
        ],
      }
    }
    if (k === 3) {
      return {
        blocks: ["AL_UP1", "AL_UP2", "U_TH_A", "U_TH_C", "U_L_P3", "PLAT_3"],
        points: [
          { id: "PU_A", state: "NORMAL" },
          { id: "PU_X", state: "NORMAL" }, // straight onto P3 (main)
        ],
      }
    }
    if (k === 4) {
      return {
        blocks: ["AL_UP1", "AL_UP2", "U_TH_A", "U_TH_C", "XOVER_U2D", "D_TH_C", "D_L_P4", "PLAT_4"],
        points: [
          { id: "PU_A", state: "NORMAL" },
          { id: "PU_X", state: "REVERSE" }, // crossover down
          { id: "PD_X", state: "REVERSE" },
        ],
      }
    }
    if (k === 5) {
      return {
        blocks: ["AL_UP1", "AL_UP2", "U_TH_A", "U_TH_C", "XOVER_U2D", "D_TH_A", "D_MID_A", "D_L_P5", "PLAT_5"],
        points: [
          { id: "PU_A", state: "NORMAL" },
          { id: "PU_X", state: "REVERSE" },
          { id: "PD_X", state: "REVERSE" },
          { id: "PD_A", state: "REVERSE" }, // diverge to D_MID_A
          { id: "PD_B", state: "NORMAL" },  // mid straight onto P5
        ],
      }
    }
    return {
      blocks: ["AL_UP1", "AL_UP2", "U_TH_A", "U_TH_C", "XOVER_U2D", "D_TH_A", "D_MID_A", "D_L_P6", "PLAT_6"],
      points: [
        { id: "PU_A", state: "NORMAL" },
        { id: "PU_X", state: "REVERSE" },
        { id: "PD_X", state: "REVERSE" },
        { id: "PD_A", state: "REVERSE" },
        { id: "PD_B", state: "REVERSE" }, // diverge lower down to P6
      ],
    }
  }

  // Helper: upDepartureBlocks(k): [PLAT_k → exit right via UP main AR_UP1, AR_UP2]
  function upDeparture(k: number): { blocks: string[]; points: RouteDef["points"] } {
    if (k === 1) {
      return {
        blocks: ["PLAT_1", "R_U_P1", "R_U_MID", "R_U_TH_A", "AR_UP1", "AR_UP2"],
        points: [
          { id: "RU_B", state: "REVERSE" }, // P1 up-converge
          { id: "RU_A", state: "REVERSE" }, // mid-ladder to main
        ],
      }
    }
    if (k === 2) {
      return {
        blocks: ["PLAT_2", "R_U_P2", "R_U_MID", "R_U_TH_A", "AR_UP1", "AR_UP2"],
        points: [
          { id: "RU_B", state: "NORMAL" }, // P2 straight
          { id: "RU_A", state: "REVERSE" },
        ],
      }
    }
    if (k === 3) {
      return {
        blocks: ["PLAT_3", "R_U_P3", "R_U_TH_C", "R_U_TH_A", "AR_UP1", "AR_UP2"],
        points: [
          { id: "RU_X", state: "NORMAL" },
          { id: "RU_A", state: "NORMAL" },
        ],
      }
    }
    if (k === 4) {
      return {
        blocks: ["PLAT_4", "R_D_P4", "R_D_TH_C", "R_XOVER_D2U", "R_U_TH_C", "R_U_TH_A", "AR_UP1", "AR_UP2"],
        points: [
          { id: "RD_X", state: "REVERSE" },
          { id: "RU_X", state: "REVERSE" },
          { id: "RU_A", state: "NORMAL" },
        ],
      }
    }
    if (k === 5) {
      return {
        blocks: ["PLAT_5", "R_D_P5", "R_D_MID", "R_D_TH_A", "R_D_TH_C", "R_XOVER_D2U", "R_U_TH_C", "R_U_TH_A", "AR_UP1", "AR_UP2"],
        points: [
          { id: "RD_B", state: "NORMAL" }, // P5 straight
          { id: "RD_A", state: "REVERSE" },
          { id: "RD_X", state: "REVERSE" },
          { id: "RU_X", state: "REVERSE" },
          { id: "RU_A", state: "NORMAL" },
        ],
      }
    }
    return {
      blocks: ["PLAT_6", "R_D_P6", "R_D_MID", "R_D_TH_A", "R_D_TH_C", "R_XOVER_D2U", "R_U_TH_C", "R_U_TH_A", "AR_UP1", "AR_UP2"],
      points: [
        { id: "RD_B", state: "REVERSE" }, // P6 low diverge
        { id: "RD_A", state: "REVERSE" },
        { id: "RD_X", state: "REVERSE" },
        { id: "RU_X", state: "REVERSE" },
        { id: "RU_A", state: "NORMAL" },
      ],
    }
  }

  // Helper: dnArrivalBlocks(k) — RIGHT to LEFT direction entry, into PLAT_k
  function dnArrival(k: number): { blocks: string[]; points: RouteDef["points"] } {
    if (k === 6) {
      return {
        blocks: ["AR_DN2", "AR_DN1", "R_D_MID", "R_D_P6", "PLAT_6"],
        points: [
          { id: "RD_A", state: "REVERSE" },
          { id: "RD_B", state: "REVERSE" }, // P6 lowest diverge
        ],
      }
    }
    if (k === 5) {
      return {
        blocks: ["AR_DN2", "AR_DN1", "R_D_MID", "R_D_P5", "PLAT_5"],
        points: [
          { id: "RD_A", state: "REVERSE" },
          { id: "RD_B", state: "NORMAL" }, // P5 straight from mid
        ],
      }
    }
    if (k === 4) {
      return {
        blocks: ["AR_DN2", "AR_DN1", "R_D_TH_A", "R_D_TH_C", "R_D_P4", "PLAT_4"],
        points: [
          { id: "RD_A", state: "NORMAL" },
          { id: "RD_X", state: "NORMAL" },
        ],
      }
    }
    if (k === 3) {
      return {
        blocks: ["AR_DN2", "AR_DN1", "R_D_TH_A", "R_D_TH_C", "R_XOVER_D2U", "R_U_TH_C", "R_U_P3", "PLAT_3"],
        points: [
          { id: "RD_A", state: "NORMAL" },
          { id: "RD_X", state: "REVERSE" },
          { id: "RU_X", state: "REVERSE" },
        ],
      }
    }
    if (k === 2) {
      return {
        blocks: ["AR_DN2", "AR_DN1", "R_D_TH_A", "R_D_TH_C", "R_XOVER_D2U", "R_U_TH_C", "R_U_TH_A", "R_U_MID", "R_U_P2", "PLAT_2"],
        points: [
          { id: "RD_A", state: "NORMAL" },
          { id: "RD_X", state: "REVERSE" },
          { id: "RU_X", state: "REVERSE" },
          { id: "RU_A", state: "REVERSE" },
          { id: "RU_B", state: "NORMAL" }, // P2 straight
        ],
      }
    }
    return {
      blocks: ["AR_DN2", "AR_DN1", "R_D_TH_A", "R_D_TH_C", "R_XOVER_D2U", "R_U_TH_C", "R_U_TH_A", "R_U_MID", "R_U_P1", "PLAT_1"],
      points: [
        { id: "RD_A", state: "NORMAL" },
        { id: "RD_X", state: "REVERSE" },
        { id: "RU_X", state: "REVERSE" },
        { id: "RU_A", state: "REVERSE" },
        { id: "RU_B", state: "REVERSE" }, // P1 diverge up
      ],
    }
  }

  // Helper: dnDepartureBlocks(k) — PLAT_k LEFT exit via DN main → AL_DN2, AL_DN1
  function dnDeparture(k: number): { blocks: string[]; points: RouteDef["points"] } {
    if (k === 6) {
      return {
        blocks: ["PLAT_6", "D_L_P6", "D_MID_A", "D_TH_A", "AL_DN2", "AL_DN1"],
        points: [
          { id: "PD_B", state: "REVERSE" },
          { id: "PD_A", state: "REVERSE" },
        ],
      }
    }
    if (k === 5) {
      return {
        blocks: ["PLAT_5", "D_L_P5", "D_MID_A", "D_TH_A", "AL_DN2", "AL_DN1"],
        points: [
          { id: "PD_B", state: "NORMAL" },
          { id: "PD_A", state: "REVERSE" },
        ],
      }
    }
    if (k === 4) {
      return {
        blocks: ["PLAT_4", "D_L_P4", "D_TH_C", "D_TH_A", "AL_DN2", "AL_DN1"],
        points: [
          { id: "PD_X", state: "NORMAL" },
          { id: "PD_A", state: "NORMAL" },
        ],
      }
    }
    if (k === 3) {
      return {
        blocks: ["PLAT_3", "U_L_P3", "U_TH_C", "XOVER_D2U", "D_TH_C", "D_TH_A", "AL_DN2", "AL_DN1"],
        points: [
          { id: "PU_X", state: "REVERSE" },
          { id: "PD_X", state: "REVERSE" },
          { id: "PD_A", state: "NORMAL" },
        ],
      }
    }
    if (k === 2) {
      return {
        blocks: ["PLAT_2", "U_L_P2", "U_MID_A", "U_TH_A", "U_TH_C", "XOVER_D2U", "D_TH_C", "D_TH_A", "AL_DN2", "AL_DN1"],
        points: [
          { id: "PU_B", state: "NORMAL" },
          { id: "PU_A", state: "REVERSE" },
          { id: "PU_X", state: "REVERSE" },
          { id: "PD_X", state: "REVERSE" },
          { id: "PD_A", state: "NORMAL" },
        ],
      }
    }
    return {
      blocks: ["PLAT_1", "U_L_P1", "U_MID_A", "U_TH_A", "U_TH_C", "XOVER_D2U", "D_TH_C", "D_TH_A", "AL_DN2", "AL_DN1"],
      points: [
        { id: "PU_B", state: "REVERSE" },
        { id: "PU_A", state: "REVERSE" },
        { id: "PU_X", state: "REVERSE" },
        { id: "PD_X", state: "REVERSE" },
        { id: "PD_A", state: "NORMAL" },
      ],
    }
  }

  // UP ARRIVAL
  for (let k = 1; k <= 6; k++) {
    const { blocks: b, points: pts } = upArrival(k)
    const built = buildRoutePoly(b, blocks)
    const pr = built.ranges.find((r) => r.blockId === `PLAT_${k}`)!
    routes[`ARR_U_P${k}`] = {
      id: `ARR_U_P${k}`,
      kind: "ARR",
      platform: k,
      from: "HL_UP",
      to: `P${k}_OUT`,
      dir: "UP",
      blocks: b,
      points: pts,
      poly: built.poly,
      ranges: built.ranges,
      stopS: pr.start + (pr.end - pr.start) * 0.62,
    }
  }

  // UP DEPARTURE
  for (let k = 1; k <= 6; k++) {
    const { blocks: b, points: pts } = upDeparture(k)
    const built = buildRoutePoly(b, blocks)
    routes[`DEP_U_P${k}`] = {
      id: `DEP_U_P${k}`,
      kind: "DEP",
      platform: k,
      from: `P${k}_OUT`,
      to: "XR_UP",
      dir: "UP",
      blocks: b,
      points: pts,
      poly: built.poly,
      ranges: built.ranges,
    }
  }

  // DN ARRIVAL
  for (let k = 1; k <= 6; k++) {
    const { blocks: b, points: pts } = dnArrival(k)
    const built = buildRoutePoly(b, blocks)
    const pr = built.ranges.find((r) => r.blockId === `PLAT_${k}`)!
    routes[`ARR_D_P${k}`] = {
      id: `ARR_D_P${k}`,
      kind: "ARR",
      platform: k,
      from: "HL_DN",
      to: `P${k}_IN`,
      dir: "DOWN",
      blocks: b,
      points: pts,
      poly: built.poly,
      ranges: built.ranges,
      stopS: pr.start + (pr.end - pr.start) * 0.38,
    }
  }

  // DN DEPARTURE
  for (let k = 1; k <= 6; k++) {
    const { blocks: b, points: pts } = dnDeparture(k)
    const built = buildRoutePoly(b, blocks)
    routes[`DEP_D_P${k}`] = {
      id: `DEP_D_P${k}`,
      kind: "DEP",
      platform: k,
      from: `P${k}_IN`,
      to: "XR_DN",
      dir: "DOWN",
      blocks: b,
      points: pts,
      poly: built.poly,
      ranges: built.ranges,
    }
  }

  // THRU_UP (UP expresses)
  {
    const b = ["AL_UP1", "AL_UP2", "U_TH_A", "U_TH_C", "THRU_UP", "R_U_TH_C", "R_U_TH_A", "AR_UP1", "AR_UP2"]
    const built = buildRoutePoly(b, blocks)
    routes["THRU_UP"] = {
      id: "THRU_UP",
      kind: "THRU",
      platform: 0,
      from: "HL_UP",
      to: "XR_UP",
      dir: "UP",
      blocks: b,
      points: [
        { id: "PU_A", state: "NORMAL" },
        { id: "PU_X", state: "NORMAL" },
        { id: "RU_X", state: "NORMAL" },
        { id: "RU_A", state: "NORMAL" },
      ],
      poly: built.poly,
      ranges: built.ranges,
      through: true,
    }
  }
  // THRU_DN (DN expresses)
  {
    const b = ["AR_DN2", "AR_DN1", "R_D_TH_A", "R_D_TH_C", "THRU_DN", "D_TH_C", "D_TH_A", "AL_DN2", "AL_DN1"]
    const built = buildRoutePoly(b, blocks)
    routes["THRU_DN"] = {
      id: "THRU_DN",
      kind: "THRU",
      platform: 0,
      from: "HL_DN",
      to: "XR_DN",
      dir: "DOWN",
      blocks: b,
      points: [
        { id: "RD_A", state: "NORMAL" },
        { id: "RD_X", state: "NORMAL" },
        { id: "PD_X", state: "NORMAL" },
        { id: "PD_A", state: "NORMAL" },
      ],
      poly: built.poly,
      ranges: built.ranges,
      through: true,
    }
  }

  for (const id in blocks) blocks[id].length = blocks[id].poly.length
  return {
    width: W,
    height: 720,
    upMainY: UP_MAIN_Y,
    dnMainY: DN_MAIN_Y,
    blocks,
    points,
    signals,
    platforms,
    routes,
  }
}
