/**
 * LAYOUT — 1800 × 1000 logical canvas
 * Strict pixel-grid coordinates. Every track uses horizontal-angle-horizontal
 * ladder turnout geometry. No orphan blocks.
 *
 * VERTICAL GRID (fixed, never change):
 *   UY sidings    : y = 70, 95, 120, 145
 *   UP MAIN       : y = 200
 *   Platforms 1-8 : y = 260, 290, 320, 350, 380, 410, 440, 470
 *   DN MAIN       : y = 540
 *   Middle sidings: y = 600, 620, 640, 660, 680, 700, 720, 740, 760, 780
 *   Lower yard    : y = 880, 905, 930, 955
 *
 * HORIZONTAL ZONES:
 *   Left approach  :    0 – 250
 *   Left throat    :  250 – 480
 *   Station body   :  480 – 1200
 *   Right throat   : 1200 – 1450
 *   Right approach : 1450 – 1800
 *
 * LADDER GEOMETRY RULES:
 *   • Approach horizontal → short 12° angled segment (30-60 px wide) → horizontal again
 *   • No diagonal spans more than 60 px horizontal
 *   • Platform fan: ladder at 40 px x-intervals from x=480
 *   • Yard sidings: ladder off lead track at x=200-340 (upper) / x=200-340 (lower)
 */

import type { Block, PointDef, SignalDef, PlatformDef, Layout, RouteDef, YardSidingDef } from "./types"
import type { Pt } from "./geometry"
import { makePolyline } from "./geometry"

export const CANVAS_W = 1800
export const CANVAS_H = 1000

export const ZONE = {
  LEFT_APP_START:    0,
  LEFT_APP_END:    250,
  LEFT_THR_START:  250,
  LEFT_THR_END:    480,
  STATION_START:   480,
  STATION_END:    1200,
  RIGHT_THR_START:1200,
  RIGHT_THR_END:  1450,
  RIGHT_APP_START:1450,
  RIGHT_APP_END:  1800,
} as const

export const Y = {
  UY1: 70, UY2: 95, UY3: 120, UY4: 145,
  UP_MAIN: 200,
  PF1: 260, PF2: 290, PF3: 320, PF4: 350,
  PF5: 380, PF6: 410, PF7: 440, PF8: 470,
  DN_MAIN: 540,
  // Middle siding lead spine
  MID_LEAD: 590,
  CS1: 600, CS2: 620, CS3: 640,
  MT1: 660, MT2: 680,
  LH1: 700, LH2: 720,
  REC: 740,
  GD1: 760, GD2: 780,
  LY1: 880, LY2: 905, LY3: 930, LY4: 955,
} as const

// tan(12°) ≈ 0.2126
const TAN12 = Math.tan((12 * Math.PI) / 180)

/** Clamp diagonal spread to [30,60] px based on vertical delta */
function spread(dy: number): number {
  return Math.min(60, Math.max(30, Math.round(Math.abs(dy) / TAN12)))
}

const p = (x: number, y: number): Pt => ({ x, y })

/** Straight horizontal segment */
const H = (x0: number, x1: number, y: number): Pt[] => [p(x0, y), p(x1, y)]

/** Vertical straight (for headshunts) */
const V = (x: number, y0: number, y1: number): Pt[] => [p(x, y0), p(x, y1)]

/**
 * 3-segment ladder rung: horizontal at fromY → angled → horizontal at toY
 * Direction +1 = left-to-right, -1 = right-to-left
 */
function rung(x0: number, fromY: number, toY: number, dir: 1 | -1 = 1): Pt[] {
  if (fromY === toY) return [p(x0, fromY)]
  const sp = spread(toY - fromY)
  const x1 = x0 + sp * dir
  return [p(x0, fromY), p(x1, toY)]
}

/**
 * Full platform track with embedded left-ladder rung:
 * stationStart → switchX (horizontal at mainY) → switchX+sp (at targetY) → stationEnd
 */
function platTrack(switchX: number, mainY: number, targetY: number,
                   stationStart = 480, stationEnd = 1200): Pt[] {
  if (mainY === targetY) return H(stationStart, stationEnd, mainY)
  const sp = spread(targetY - mainY)
  return [
    p(stationStart,     mainY),
    p(switchX,          mainY),
    p(switchX + sp,     targetY),
    p(stationEnd,       targetY),
  ]
}

/**
 * Mirror of platTrack for right throat:
 * stationStart → (stationEnd - sp) (at targetY) → switchX (mainY) → stationEnd+extra
 */
function platTrackRight(switchX: number, mainY: number, targetY: number,
                        stationStart = 480, stationEnd = 1200, extraEnd = 1450): Pt[] {
  if (mainY === targetY) return H(stationStart, extraEnd, mainY)
  const sp = spread(targetY - mainY)
  return [
    p(stationStart,    targetY),
    p(switchX - sp,    targetY),
    p(switchX,         mainY),
    p(extraEnd,        mainY),
  ]
}

export function buildLayout(): Layout {
  const blocks: Record<string, Block> = {}
  const points: Record<string, PointDef> = {}
  const signals: Record<string, SignalDef> = {}

  function addBlock(id: string, pts: Pt[], kind: Block["kind"], section?: Block["section"]) {
    const poly = makePolyline(pts)
    blocks[id] = { id, poly, length: poly.length, kind, occupied: false, lockedBy: null, section }
  }

  // ════════════════════════════════════════════════════════════════════════════
  //  MAIN LINES — x=0 to x=1800, complete horizontal runs
  // ════════════════════════════════════════════════════════════════════════════
  // UP main split at throat entry/exit for occupancy
  addBlock("AL_UP1",   H(0,   150, Y.UP_MAIN), "approach", "station")
  addBlock("AL_UP2",   H(150, 250, Y.UP_MAIN), "approach", "station")
  addBlock("U_TH_A",   H(250, 340, Y.UP_MAIN), "throat",   "station")
  addBlock("U_TH_B",   H(340, 480, Y.UP_MAIN), "throat",   "station")
  addBlock("THRU_UP",  H(480,1200, Y.UP_MAIN), "mainline", "station")
  addBlock("R_U_TH_B", H(1200,1350,Y.UP_MAIN), "throat",   "station")
  addBlock("R_U_TH_A", H(1350,1450,Y.UP_MAIN), "throat",   "station")
  addBlock("AR_UP1",   H(1450,1650,Y.UP_MAIN), "approach", "station")
  addBlock("AR_UP2",   H(1650,1800,Y.UP_MAIN), "approach", "station")

  // DN main
  addBlock("AL_DN1",   H(0,   150, Y.DN_MAIN), "approach", "station")
  addBlock("AL_DN2",   H(150, 250, Y.DN_MAIN), "approach", "station")
  addBlock("D_TH_A",   H(250, 340, Y.DN_MAIN), "throat",   "station")
  addBlock("D_TH_B",   H(340, 480, Y.DN_MAIN), "throat",   "station")
  addBlock("THRU_DN",  H(480,1200, Y.DN_MAIN), "mainline", "station")
  addBlock("R_D_TH_B", H(1200,1350,Y.DN_MAIN), "throat",   "station")
  addBlock("R_D_TH_A", H(1350,1450,Y.DN_MAIN), "throat",   "station")
  addBlock("AR_DN1",   H(1450,1650,Y.DN_MAIN), "approach", "station")
  addBlock("AR_DN2",   H(1650,1800,Y.DN_MAIN), "approach", "station")

  // ════════════════════════════════════════════════════════════════════════════
  //  PLATFORM TRACKS — left ladder from UP MAIN, right ladder back to UP MAIN
  //  Left fan: ladder turnouts at x = 480, 520, 560, 600, 640, 680, 720, 760
  //  Each platform track runs from switchX+sp through to stationEnd
  //
  //  Platform 4 (y=350) is the main-line adjacent platform — least diverge.
  //  Fan radiates UP (PF3→PF1) and DOWN (PF5→PF8).
  // ════════════════════════════════════════════════════════════════════════════
  const PLAT_LEFT_BASE = 480
  const PLAT_STEP      =  40

  // Platform y values in order PF1..PF8
  const platYs = [Y.PF1,Y.PF2,Y.PF3,Y.PF4,Y.PF5,Y.PF6,Y.PF7,Y.PF8]

  for (let i = 0; i < 8; i++) {
    const k     = i + 1                          // platform number 1–8
    const swX   = PLAT_LEFT_BASE + i * PLAT_STEP // 480, 520, 560, …, 760
    const py    = platYs[i]
    const sp    = spread(py - Y.UP_MAIN)
    // Full track: horizontal at UP_MAIN → turnout → horizontal at py → station end
    addBlock(`PLAT_${k}`, platTrack(swX, Y.UP_MAIN, py, PLAT_LEFT_BASE, 1200), "platform", "station")
    // Right-throat lead back from platform to right main line
    // Mirror ladder: from 1200, turnout at (1200 + (7-i)*40) converging back to UP_MAIN
    const rSwX = 1200 + (7 - i) * PLAT_STEP      // 1480, 1440, 1400, …, 1200 — rightward
    addBlock(`R_U_L_P${k}`, platTrackRight(rSwX, Y.UP_MAIN, py, 1200, 1200, 1450), "lead", "station")
  }

  // DN MAIN left ladder: platforms fan UP from y=540
  // DN trains arrive from right, platforms above DN main  
  // PF5 (y=380) is closest to DN main (y=540), PF8 (y=470) farthest
  // But also PF1 (y=260) — farthest above. Same ladder, opposite direction.
  for (let i = 0; i < 8; i++) {
    const k   = i + 1
    const swX = PLAT_LEFT_BASE + i * PLAT_STEP
    const py  = platYs[i]
    // DN arrival leads share the same left ladder position as UP leads —
    // they diverge from DN_MAIN at the same X as UP leads diverge from UP_MAIN
    addBlock(`D_L_P${k}`, platTrack(swX, Y.DN_MAIN, py, PLAT_LEFT_BASE, 1200), "lead", "station")
  }

  // DN right-throat leads
  for (let i = 0; i < 8; i++) {
    const k   = i + 1
    const rSwX = 1200 + (7 - i) * PLAT_STEP
    const py  = platYs[i]
    addBlock(`R_D_L_P${k}`, platTrackRight(rSwX, Y.DN_MAIN, py, 1200, 1200, 1450), "lead", "station")
  }

  // ════════════════════════════════════════════════════════════════════════════
  //  CROSSOVERS — x=360→420 (left) and x=1380→1420 (right)
  //  Two short angled segments between UP_MAIN (y=200) and DN_MAIN (y=540)
  //  XOVER_U2D: from UP to DN, XOVER_D2U: from DN to UP
  // ════════════════════════════════════════════════════════════════════════════
  const XO_L = 360, XO_L_END = 420
  const XO_R = 1380, XO_R_END = 1420

  addBlock("XOVER_U2D", [p(XO_L, Y.UP_MAIN), p(XO_L_END, Y.DN_MAIN)],     "crossover", "station")
  addBlock("XOVER_D2U", [p(XO_L, Y.DN_MAIN), p(XO_L_END, Y.UP_MAIN)],     "crossover", "station")
  addBlock("R_XOVER_U2D", [p(XO_R, Y.UP_MAIN), p(XO_R_END, Y.DN_MAIN)],   "crossover", "station")
  addBlock("R_XOVER_D2U", [p(XO_R, Y.DN_MAIN), p(XO_R_END, Y.UP_MAIN)],   "crossover", "station")

  // ════════════════════════════════════════════════════════════════════════════
  //  UPPER LOCO YARD — y=70,95,120,145
  //  UY_LEAD: horizontal at y=160, runs x=180→440
  //  Each siding diverges off UY_LEAD via ladder at x=200,240,280,320
  //  UY_LEAD connects to UP_MAIN via rung at x=440
  //  Each siding starts at right end of ladder rung and runs LEFT to x=50 (buffer stop)
  // ════════════════════════════════════════════════════════════════════════════
  const UY_LEAD_Y   = 160   // spine Y for upper yard lead
  const UY_LEAD_X0  = 180
  const UY_LEAD_X1  = 440
  const UY_SIDING_START = 50  // left (buffer stop end)

  // UY lead spine
  addBlock("UY_LEAD", H(UY_LEAD_X0, UY_LEAD_X1, UY_LEAD_Y), "yard", "upper_yard")

  // Connection from UY_LEAD to UP_MAIN via rung at x=440
  addBlock("UY_NECK", [...rung(UY_LEAD_X1, UY_LEAD_Y, Y.UP_MAIN, 1)], "lead", "upper_yard")

  const uySidingYs  = [Y.UY1, Y.UY2, Y.UY3, Y.UY4]
  const uyLadderXs  = [200, 240, 280, 320]

  for (let i = 0; i < 4; i++) {
    const sy  = uySidingYs[i]
    const lx  = uyLadderXs[i]
    const sp2 = spread(sy - UY_LEAD_Y)
    const sidStart = lx + sp2   // right end after the rung
    // Rung from lead to siding y
    addBlock(`UY_L${i+1}`, [p(lx, UY_LEAD_Y), p(sidStart, sy)], "lead", "upper_yard")
    // Siding from sidStart back LEFT to buffer stop
    addBlock(`UY_S${i+1}`, H(UY_SIDING_START, sidStart, sy), "yard", "upper_yard")
    // Buffer stop at left end
    addBlock(`UY_BS${i+1}`, [p(UY_SIDING_START - 4, sy), p(UY_SIDING_START + 4, sy)], "headshunt", "upper_yard")
  }

  // ════════════════════════════════════════════════════════════════════════════
  //  LOWER YARD — y=880,905,930,955
  //  LY_LEAD: horizontal at y=860, runs x=180→440
  //  Connects to DN_MAIN via rung at x=440
  // ════════════════════════════════════════════════════════════════════════════
  const LY_LEAD_Y  = 860
  const LY_LEAD_X0 = 180
  const LY_LEAD_X1 = 440
  const LY_SIDING_START = 50

  addBlock("LY_LEAD", H(LY_LEAD_X0, LY_LEAD_X1, LY_LEAD_Y), "yard", "lower_yard")
  addBlock("LY_NECK", [...rung(LY_LEAD_X1, LY_LEAD_Y, Y.DN_MAIN, 1)], "lead", "lower_yard")

  const lySidingYs = [Y.LY1, Y.LY2, Y.LY3, Y.LY4]
  const lyLadderXs = [200, 240, 280, 320]

  for (let i = 0; i < 4; i++) {
    const sy  = lySidingYs[i]
    const lx  = lyLadderXs[i]
    const sp2 = spread(sy - LY_LEAD_Y)
    const sidStart = lx + sp2
    addBlock(`LY_L${i+1}`, [p(lx, LY_LEAD_Y), p(sidStart, sy)], "lead", "lower_yard")
    addBlock(`LY_S${i+1}`, H(LY_SIDING_START, sidStart, sy), "yard", "lower_yard")
    addBlock(`LY_BS${i+1}`, [p(LY_SIDING_START - 4, sy), p(LY_SIDING_START + 4, sy)], "headshunt", "lower_yard")
  }

  // ════════════════════════════════════════════════════════════════════════════
  //  MIDDLE SIDINGS — y=600..780 (10 sidings)
  //  Spine lead at y=MID_LEAD_Y=590, runs x=440→1450
  //  Each siding takes a ladder rung off the spine
  //  Spine connects to DN_MAIN at x=440 via rung
  //  Goods lines (GD1, GD2) exit right through to x=1800
  // ════════════════════════════════════════════════════════════════════════════
  const MID_LEAD_Y    = Y.MID_LEAD   // 590
  const MID_LEAD_X0   = 440
  const MID_LEAD_X1   = 1450

  addBlock("MID_LEAD_NECK", [...rung(MID_LEAD_X0, Y.DN_MAIN, MID_LEAD_Y, 1)],  "lead", "station")
  addBlock("MID_LEAD",       H(MID_LEAD_X0, MID_LEAD_X1, MID_LEAD_Y),           "yard", "station")

  // For each siding, stagger ladder positions at 40px intervals starting x=480
  const midSidings: { id: string; y: number; endX: number }[] = [
    { id: "CS1", y: Y.CS1, endX: 1450 },
    { id: "CS2", y: Y.CS2, endX: 1450 },
    { id: "CS3", y: Y.CS3, endX: 1450 },
    { id: "MT1", y: Y.MT1, endX: 1450 },
    { id: "MT2", y: Y.MT2, endX: 1450 },
    { id: "LH1", y: Y.LH1, endX: 1450 },
    { id: "LH2", y: Y.LH2, endX: 1450 },
    { id: "REC", y: Y.REC, endX: 1450 },
    { id: "GD1", y: Y.GD1, endX: 1800 }, // goods → exits right
    { id: "GD2", y: Y.GD2, endX: 1800 }, // goods → exits right
  ]

  for (let i = 0; i < midSidings.length; i++) {
    const ms   = midSidings[i]
    const lx   = MID_LEAD_X0 + 40 + i * 40  // 480, 520, 560, …, 840
    const sp2  = spread(ms.y - MID_LEAD_Y)
    const sidX = lx + sp2
    addBlock(`MS_L_${ms.id}`, [p(lx, MID_LEAD_Y), p(sidX, ms.y)], "lead", "station")
    addBlock(`MS_${ms.id}`,    H(sidX, ms.endX, ms.y),               "yard", "station")
    // Buffer stops on non-goods sidings at right end
    if (ms.endX !== 1800) {
      addBlock(`MS_BS_${ms.id}`, [p(ms.endX - 4, ms.y), p(ms.endX + 4, ms.y)], "headshunt", "station")
    }
  }

  // Loco Holding sidings also connect upward to UY_LEAD via a dedicated link
  // LH1/LH2 → UY_LEAD cross-link: rung from y=700 down to y=160 at x=450
  // This is a single cross-link block connecting the two yard systems
  const LH_LINK_X = 450
  addBlock("LH_UY_LINK", [
    p(LH_LINK_X, Y.LH1),
    ...rung(LH_LINK_X, Y.LH1, UY_LEAD_Y, 1),
  ], "lead", "upper_yard")

  // Reception line connects to Carriage Stables via a short vertical link
  addBlock("REC_CS_LINK", V(480, Y.REC, Y.CS1), "lead", "station")

  // ════════════════════════════════════════════════════════════════════════════
  //  POINTS — all located at their track divergence x
  // ════════════════════════════════════════════════════════════════════════════
  function addPt(id: string, at: Pt, nTip: Pt, rTip: Pt) {
    points[id] = { id, at, normalTip: nTip, reverseTip: rTip, state: "NORMAL", moving: false, lockedBy: null }
  }
  const TIP = 22 // blade tip length

  // ── Left throat UP main → platforms ────────────────────────────────────────
  for (let i = 0; i < 8; i++) {
    const swX = PLAT_LEFT_BASE + i * PLAT_STEP
    const py  = platYs[i]
    addPt(`PU_${i+1}`,
      p(swX, Y.UP_MAIN),
      p(swX + TIP, Y.UP_MAIN),   // NORMAL: through on main
      p(swX + TIP, py),           // REVERSE: diverge to platform
    )
  }

  // ── Left throat DN main → platforms ────────────────────────────────────────
  for (let i = 0; i < 8; i++) {
    const swX = PLAT_LEFT_BASE + i * PLAT_STEP
    const py  = platYs[i]
    addPt(`PD_${i+1}`,
      p(swX, Y.DN_MAIN),
      p(swX + TIP, Y.DN_MAIN),
      p(swX + TIP, py),
    )
  }

  // ── Right throat UP ────────────────────────────────────────────────────────
  for (let i = 0; i < 8; i++) {
    const rSwX = 1200 + (7 - i) * PLAT_STEP
    const py   = platYs[i]
    addPt(`RU_${i+1}`,
      p(rSwX, Y.UP_MAIN),
      p(rSwX - TIP, Y.UP_MAIN),
      p(rSwX - TIP, py),
    )
  }

  // ── Right throat DN ────────────────────────────────────────────────────────
  for (let i = 0; i < 8; i++) {
    const rSwX = 1200 + (7 - i) * PLAT_STEP
    const py   = platYs[i]
    addPt(`RD_${i+1}`,
      p(rSwX, Y.DN_MAIN),
      p(rSwX - TIP, Y.DN_MAIN),
      p(rSwX - TIP, py),
    )
  }

  // ── Left crossover points ───────────────────────────────────────────────────
  addPt("PU_X", p(XO_L, Y.UP_MAIN), p(XO_L + TIP, Y.UP_MAIN), p(XO_L + TIP, Y.DN_MAIN))
  addPt("PD_X", p(XO_L, Y.DN_MAIN), p(XO_L + TIP, Y.DN_MAIN), p(XO_L + TIP, Y.UP_MAIN))

  // ── Right crossover points ──────────────────────────────────────────────────
  addPt("RU_X", p(XO_R, Y.UP_MAIN), p(XO_R - TIP, Y.UP_MAIN), p(XO_R - TIP, Y.DN_MAIN))
  addPt("RD_X", p(XO_R, Y.DN_MAIN), p(XO_R - TIP, Y.DN_MAIN), p(XO_R - TIP, Y.UP_MAIN))

  // ── Upper yard ──────────────────────────────────────────────────────────────
  addPt("UY_IN", p(UY_LEAD_X1, UY_LEAD_Y), p(UY_LEAD_X1 + TIP, UY_LEAD_Y), p(UY_LEAD_X1 + TIP, Y.UP_MAIN))
  for (let i = 0; i < 4; i++) {
    addPt(`UY_P${i+1}`, p(uyLadderXs[i], UY_LEAD_Y),
      p(uyLadderXs[i] + TIP, UY_LEAD_Y),
      p(uyLadderXs[i] + TIP, uySidingYs[i]))
  }

  // ── Lower yard ──────────────────────────────────────────────────────────────
  addPt("LY_IN", p(LY_LEAD_X1, LY_LEAD_Y), p(LY_LEAD_X1 + TIP, LY_LEAD_Y), p(LY_LEAD_X1 + TIP, Y.DN_MAIN))
  for (let i = 0; i < 4; i++) {
    addPt(`LY_P${i+1}`, p(lyLadderXs[i], LY_LEAD_Y),
      p(lyLadderXs[i] + TIP, LY_LEAD_Y),
      p(lyLadderXs[i] + TIP, lySidingYs[i]))
  }

  // ── Middle sidings lead → DN MAIN ────────────────────────────────────────────
  addPt("MS_IN", p(MID_LEAD_X0, Y.DN_MAIN), p(MID_LEAD_X0 + TIP, Y.DN_MAIN), p(MID_LEAD_X0 + TIP, MID_LEAD_Y))
  for (let i = 0; i < midSidings.length; i++) {
    const lx = MID_LEAD_X0 + 40 + i * 40
    const ms = midSidings[i]
    addPt(`MS_P${i+1}`, p(lx, MID_LEAD_Y),
      p(lx + TIP, MID_LEAD_Y),
      p(lx + TIP, ms.y))
  }

  // ════════════════════════════════════════════════════════════════════════════
  //  SIGNALS
  // ════════════════════════════════════════════════════════════════════════════
  function addSig(id: string, at: Pt, dir: "UP"|"DOWN", kind: SignalDef["kind"]) {
    signals[id] = { id, at, dir, kind, facingAngle: dir === "UP" ? 0 : Math.PI }
  }

  // Main line home + distant (left approach)
  addSig("DL_UP", p(60,  Y.UP_MAIN - 20), "UP",   "distant")
  addSig("HL_UP", p(220, Y.UP_MAIN - 20), "UP",   "home")
  addSig("DL_DN", p(1740,Y.DN_MAIN + 20), "DOWN", "distant")
  addSig("HL_DN", p(1560,Y.DN_MAIN + 20), "DOWN", "home")

  // Exit signals
  addSig("XR_UP", p(1560, Y.UP_MAIN - 20), "UP",   "home")
  addSig("XR_DN", p(240,  Y.DN_MAIN + 20), "DOWN", "home")

  // Platform starters (right + left end of each platform)
  for (let i = 0; i < 8; i++) {
    addSig(`P${i+1}_OUT`, p(1205, platYs[i] - 16), "UP",   "starter")
    addSig(`P${i+1}_IN`,  p(476,  platYs[i] - 16), "DOWN", "starter")
  }

  // Upper yard shunt signals (at ladder rung entry, right end of each siding)
  for (let i = 0; i < 4; i++) {
    addSig(`UY_SH${i+1}`, p(uyLadderXs[i] + 4, uySidingYs[i] - 12), "UP", "shunt")
  }

  // Middle sidings shunt signals (at lead rung entry, left end of each siding)
  for (let i = 0; i < midSidings.length; i++) {
    const lx  = MID_LEAD_X0 + 40 + i * 40
    const sp2 = spread(midSidings[i].y - MID_LEAD_Y)
    addSig(`MS_SH${i+1}`, p(lx + sp2 + 4, midSidings[i].y - 10), "UP", "shunt")
  }

  // Lower yard shunt signals
  for (let i = 0; i < 4; i++) {
    addSig(`LY_SH${i+1}`, p(lyLadderXs[i] + 4, lySidingYs[i] - 12), "UP", "shunt")
  }

  // ════════════════════════════════════════════════════════════════════════════
  //  PLATFORMS metadata
  // ════════════════════════════════════════════════════════════════════════════
  const platLenM = [240,250,300,360,360,300,250,240]
  const platforms: PlatformDef[] = []
  for (let i = 0; i < 8; i++) {
    const k = i + 1
    platforms.push({
      id: `P${k}`, index: k, blockId: `PLAT_${k}`,
      y: platYs[i], xStart: 480, xEnd: 1200,
      lengthM: platLenM[i], isMain: k === 4 || k === 5,
    })
  }

  // ════════════════════════════════════════════════════════════════════════════
  //  YARD SIDINGS metadata
  // ════════════════════════════════════════════════════════════════════════════
  const yardSidings: YardSidingDef[] = [
    { id:"UY1", label:"Loco Stable 1",   blockId:"UY_S1", section:"upper_yard", y:Y.UY1, xStart:UY_SIDING_START, xEnd:uyLadderXs[0]+spread(Y.UY1-UY_LEAD_Y), purpose:"loco_stable" },
    { id:"UY2", label:"Loco Stable 2",   blockId:"UY_S2", section:"upper_yard", y:Y.UY2, xStart:UY_SIDING_START, xEnd:uyLadderXs[1]+spread(Y.UY2-UY_LEAD_Y), purpose:"loco_stable" },
    { id:"UY3", label:"Loco Stable 3",   blockId:"UY_S3", section:"upper_yard", y:Y.UY3, xStart:UY_SIDING_START, xEnd:uyLadderXs[2]+spread(Y.UY3-UY_LEAD_Y), purpose:"loco_stable" },
    { id:"UY4", label:"Holding Line",    blockId:"UY_S4", section:"upper_yard", y:Y.UY4, xStart:UY_SIDING_START, xEnd:uyLadderXs[3]+spread(Y.UY4-UY_LEAD_Y), purpose:"holding"     },
    { id:"CS1", label:"Carriage Stable 1", blockId:"MS_CS1", section:"lower_yard", y:Y.CS1, xStart:MID_LEAD_X0+80+spread(Y.CS1-MID_LEAD_Y), xEnd:1450, purpose:"carriage_stable" },
    { id:"CS2", label:"Carriage Stable 2", blockId:"MS_CS2", section:"lower_yard", y:Y.CS2, xStart:MID_LEAD_X0+120+spread(Y.CS2-MID_LEAD_Y), xEnd:1450, purpose:"carriage_stable" },
    { id:"CS3", label:"Carriage Stable 3", blockId:"MS_CS3", section:"lower_yard", y:Y.CS3, xStart:MID_LEAD_X0+160+spread(Y.CS3-MID_LEAD_Y), xEnd:1450, purpose:"carriage_stable" },
    { id:"MT1", label:"Maintenance 1",  blockId:"MS_MT1", section:"lower_yard", y:Y.MT1, xStart:MID_LEAD_X0+200+spread(Y.MT1-MID_LEAD_Y), xEnd:1450, purpose:"maintenance"     },
    { id:"MT2", label:"Maintenance 2",  blockId:"MS_MT2", section:"lower_yard", y:Y.MT2, xStart:MID_LEAD_X0+240+spread(Y.MT2-MID_LEAD_Y), xEnd:1450, purpose:"maintenance"     },
    { id:"LH1", label:"Loco Holding 1", blockId:"MS_LH1", section:"lower_yard", y:Y.LH1, xStart:MID_LEAD_X0+280+spread(Y.LH1-MID_LEAD_Y), xEnd:1450, purpose:"loco_stable"     },
    { id:"LH2", label:"Loco Holding 2", blockId:"MS_LH2", section:"lower_yard", y:Y.LH2, xStart:MID_LEAD_X0+320+spread(Y.LH2-MID_LEAD_Y), xEnd:1450, purpose:"loco_stable"     },
    { id:"REC", label:"Reception Line", blockId:"MS_REC", section:"lower_yard", y:Y.REC, xStart:MID_LEAD_X0+360+spread(Y.REC-MID_LEAD_Y), xEnd:1450, purpose:"holding"          },
    { id:"GD1", label:"Goods Line 1",   blockId:"MS_GD1", section:"lower_yard", y:Y.GD1, xStart:MID_LEAD_X0+400+spread(Y.GD1-MID_LEAD_Y), xEnd:1800, purpose:"goods"           },
    { id:"GD2", label:"Goods Line 2",   blockId:"MS_GD2", section:"lower_yard", y:Y.GD2, xStart:MID_LEAD_X0+440+spread(Y.GD2-MID_LEAD_Y), xEnd:1800, purpose:"goods"           },
    { id:"LY1", label:"Reception Siding", blockId:"LY_S1", section:"lower_yard", y:Y.LY1, xStart:LY_SIDING_START, xEnd:lyLadderXs[0]+spread(Y.LY1-LY_LEAD_Y), purpose:"holding"     },
    { id:"LY2", label:"Goods Holding",    blockId:"LY_S2", section:"lower_yard", y:Y.LY2, xStart:LY_SIDING_START, xEnd:lyLadderXs[1]+spread(Y.LY2-LY_LEAD_Y), purpose:"goods"       },
    { id:"LY3", label:"Maintenance Bay",  blockId:"LY_S3", section:"lower_yard", y:Y.LY3, xStart:LY_SIDING_START, xEnd:lyLadderXs[2]+spread(Y.LY3-LY_LEAD_Y), purpose:"maintenance" },
    { id:"LY4", label:"ETS / Fuel Road",  blockId:"LY_S4", section:"lower_yard", y:Y.LY4, xStart:LY_SIDING_START, xEnd:lyLadderXs[3]+spread(Y.LY4-LY_LEAD_Y), purpose:"loco_stable" },
  ]

  // ════════════════════════════════════════════════════════════════════════════
  //  ROUTES
  // ════════════════════════════════════════════════════════════════════════════
  const routes: Record<string, RouteDef> = {}

  function buildRoute(id: string, kind: RouteDef["kind"], platform: number,
                      dir: "UP"|"DOWN", chain: string[], pts: RouteDef["points"]) {
    const allPts: Pt[] = []
    let s = 0
    const ranges: RouteDef["ranges"] = []
    for (const bid of chain) {
      const blk = blocks[bid]
      if (!blk) continue
      const bpts = blk.poly.pts
      const start = s
      if (allPts.length > 0) {
        const last = allPts[allPts.length - 1]
        const first = bpts[0]
        if (Math.abs(last.x - first.x) > 0.5 || Math.abs(last.y - first.y) > 0.5) {
          allPts.push({ ...first })
          s += Math.hypot(first.x - last.x, first.y - last.y)
        }
      } else {
        allPts.push({ ...bpts[0] })
      }
      for (let i = 1; i < bpts.length; i++) {
        const prev = allPts[allPts.length - 1]
        allPts.push({ ...bpts[i] })
        s += Math.hypot(bpts[i].x - prev.x, bpts[i].y - prev.y)
      }
      ranges.push({ blockId: bid, start, end: s })
    }
    const poly = makePolyline(allPts)
    const platRange = ranges.find(r => r.blockId === `PLAT_${platform}`)
    const stopS = platRange
      ? platRange.start + (platRange.end - platRange.start) * (dir === "UP" ? 0.62 : 0.38)
      : undefined
    routes[id] = { id, kind, platform, from: chain[0], to: chain[chain.length - 1], dir, blocks: chain, points: pts, poly, ranges, stopS }
  }

  // Arrivals UP (west → east, stop at platform)
  for (let k = 1; k <= 8; k++) {
    buildRoute(`ARR_U_P${k}`, "ARR", k, "UP",
      ["AL_UP1","AL_UP2","U_TH_A","U_TH_B",`PLAT_${k}`],
      [{ id: `PU_${k}`, state: "REVERSE" }])
  }
  // Departures UP (platform → east)
  for (let k = 1; k <= 8; k++) {
    buildRoute(`DEP_U_P${k}`, "DEP", k, "UP",
      [`PLAT_${k}`,`R_U_L_P${k}`,"R_U_TH_B","R_U_TH_A","AR_UP1","AR_UP2"],
      [{ id: `RU_${k}`, state: "REVERSE" }])
  }
  // Arrivals DN (east → west, stop at platform)
  for (let k = 1; k <= 8; k++) {
    buildRoute(`ARR_D_P${k}`, "ARR", k, "DOWN",
      ["AR_DN2","AR_DN1","R_D_TH_A","R_D_TH_B",`R_D_L_P${k}`,`PLAT_${k}`],
      [{ id: `RD_${k}`, state: "REVERSE" }])
  }
  // Departures DN (platform → west)
  for (let k = 1; k <= 8; k++) {
    buildRoute(`DEP_D_P${k}`, "DEP", k, "DOWN",
      [`PLAT_${k}`,`D_L_P${k}`,"D_TH_B","D_TH_A","AL_DN2","AL_DN1"],
      [{ id: `PD_${k}`, state: "REVERSE" }])
  }
  // Through routes
  buildRoute("THRU_UP","THRU",0,"UP",
    ["AL_UP1","AL_UP2","U_TH_A","U_TH_B","THRU_UP","R_U_TH_B","R_U_TH_A","AR_UP1","AR_UP2"],
    [])
  buildRoute("THRU_DN","THRU",0,"DOWN",
    ["AR_DN2","AR_DN1","R_D_TH_A","R_D_TH_B","THRU_DN","D_TH_B","D_TH_A","AL_DN2","AL_DN1"],
    [])

  // Finalise lengths
  for (const id in blocks) blocks[id].length = blocks[id].poly.length

  return {
    width: CANVAS_W, height: CANVAS_H,
    upMainY: Y.UP_MAIN, dnMainY: Y.DN_MAIN,
    blocks, points, signals, platforms, yardSidings, routes,
  }
}
