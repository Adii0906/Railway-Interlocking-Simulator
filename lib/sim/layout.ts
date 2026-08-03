import type { Block, PointDef, SignalDef, PlatformDef, Layout, RouteDef, YardSidingDef } from "./types"
import type { Pt } from "./geometry"
import { makePolyline } from "./geometry"

// ─────────────────────────────────────────────────────────────────────────────
//  CANONICAL LAYOUT — 1800 × 1000 logical canvas
//  Every coordinate is derived from the spec grid. Do not edit ad-hoc.
// ─────────────────────────────────────────────────────────────────────────────

export const CANVAS_W = 1800
export const CANVAS_H = 1000

// ── Horizontal zones ──────────────────────────────────────────────────────────
export const ZONE = {
  LEFT_APP_START:   0,
  LEFT_APP_END:   250,
  LEFT_THR_START: 250,
  LEFT_THR_END:   480,
  STATION_START:  480,
  STATION_END:   1200,
  RIGHT_THR_START:1200,
  RIGHT_THR_END:  1450,
  RIGHT_APP_START:1450,
  RIGHT_APP_END:  1800,
} as const

// ── Fixed vertical grid ───────────────────────────────────────────────────────
export const Y = {
  // Upper loco yard sidings
  UY1: 70, UY2: 95, UY3: 120, UY4: 145,
  // Main lines
  UP_MAIN: 200,
  DN_MAIN: 540,
  // Platforms (8 tracks)
  PF1: 260, PF2: 290, PF3: 320, PF4: 350,
  PF5: 380, PF6: 410, PF7: 440, PF8: 470,
  // Middle sidings
  CS1: 600, CS2: 620, CS3: 640,
  MT1: 660, MT2: 680,
  LH1: 700, LH2: 720,
  REC: 740,
  GD1: 760, GD2: 780,
  // Lower yard sidings
  LY1: 880, LY2: 905, LY3: 930, LY4: 955,
} as const

const p = (x: number, y: number): Pt => ({ x, y })

// Bezier approximation via smoothLead (cubic S-curve, 20 samples)
function bezierCurve(a: Pt, b: Pt, samples = 20): Pt[] {
  const pts: Pt[] = []
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const ease = t * t * (3 - 2 * t)
    pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * ease })
  }
  return pts
}

function straight(a: Pt, b: Pt): Pt[] {
  return [a, b]
}

// Buffer stop marker: stored as a very short perpendicular stub
function bufferStop(x: number, y: number): Pt[] {
  // Represented as two points very close together — renderer draws the stop marker
  return [p(x - 4, y), p(x + 4, y)]
}

export function buildLayout(): Layout {
  const blocks: Record<string, Block> = {}
  const points: Record<string, PointDef> = {}
  const signals: Record<string, SignalDef> = {}

  function addBlock(id: string, pts: Pt[], kind: Block["kind"], section?: Block["section"]) {
    const poly = makePolyline(pts)
    blocks[id] = { id, poly, length: poly.length, kind, occupied: false, lockedBy: null, section }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  UP MAIN LINE — x=0 to x=1800, y=200
  // ═══════════════════════════════════════════════════════════════════════════
  addBlock("AL_UP1",    straight(p(0,    Y.UP_MAIN), p(150, Y.UP_MAIN)), "approach", "station")
  addBlock("AL_UP2",    straight(p(150,  Y.UP_MAIN), p(250, Y.UP_MAIN)), "approach", "station")
  addBlock("U_TH_A",   straight(p(250,  Y.UP_MAIN), p(350, Y.UP_MAIN)), "throat",   "station")
  addBlock("U_TH_B",   straight(p(350,  Y.UP_MAIN), p(480, Y.UP_MAIN)), "throat",   "station")
  addBlock("THRU_UP",  straight(p(480,  Y.UP_MAIN), p(1200,Y.UP_MAIN)), "mainline", "station")
  addBlock("R_U_TH_B", straight(p(1200, Y.UP_MAIN), p(1350,Y.UP_MAIN)), "throat",   "station")
  addBlock("R_U_TH_A", straight(p(1350, Y.UP_MAIN), p(1450,Y.UP_MAIN)), "throat",   "station")
  addBlock("AR_UP1",   straight(p(1450, Y.UP_MAIN), p(1650,Y.UP_MAIN)), "approach", "station")
  addBlock("AR_UP2",   straight(p(1650, Y.UP_MAIN), p(1800,Y.UP_MAIN)), "approach", "station")

  // ═══════════════════════════════════════════════════════════════════════════
  //  DOWN MAIN LINE — x=0 to x=1800, y=540
  // ═══════════════════════════════════════════════════════════════════════════
  addBlock("AL_DN1",   straight(p(0,    Y.DN_MAIN), p(150, Y.DN_MAIN)), "approach", "station")
  addBlock("AL_DN2",   straight(p(150,  Y.DN_MAIN), p(250, Y.DN_MAIN)), "approach", "station")
  addBlock("D_TH_A",   straight(p(250,  Y.DN_MAIN), p(350, Y.DN_MAIN)), "throat",   "station")
  addBlock("D_TH_B",   straight(p(350,  Y.DN_MAIN), p(480, Y.DN_MAIN)), "throat",   "station")
  addBlock("THRU_DN",  straight(p(480,  Y.DN_MAIN), p(1200,Y.DN_MAIN)), "mainline", "station")
  addBlock("R_D_TH_B", straight(p(1200, Y.DN_MAIN), p(1350,Y.DN_MAIN)), "throat",   "station")
  addBlock("R_D_TH_A", straight(p(1350, Y.DN_MAIN), p(1450,Y.DN_MAIN)), "throat",   "station")
  addBlock("AR_DN1",   straight(p(1450, Y.DN_MAIN), p(1650,Y.DN_MAIN)), "approach", "station")
  addBlock("AR_DN2",   straight(p(1650, Y.DN_MAIN), p(1800,Y.DN_MAIN)), "approach", "station")

  // ═══════════════════════════════════════════════════════════════════════════
  //  PLATFORM TRACKS  PF1–PF8  (x=480 to x=1200)
  // ═══════════════════════════════════════════════════════════════════════════
  const PLAT_Ys = [Y.PF1,Y.PF2,Y.PF3,Y.PF4,Y.PF5,Y.PF6,Y.PF7,Y.PF8]
  for (let i = 1; i <= 8; i++) {
    addBlock(`PLAT_${i}`, straight(p(480, PLAT_Ys[i-1]), p(1200, PLAT_Ys[i-1])), "platform", "station")
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  LEFT THROAT LEAD CURVES — UP MAIN to PF1–PF8
  //  Fan out from (480, 200) into bezier curves reaching platform y at x=580
  // ═══════════════════════════════════════════════════════════════════════════
  for (let i = 1; i <= 8; i++) {
    addBlock(`U_L_P${i}`,
      bezierCurve(p(480, Y.UP_MAIN), p(480, PLAT_Ys[i-1])),
      "lead", "station")
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  LEFT THROAT LEAD CURVES — DN MAIN to PF1–PF8
  //  Fan up from (480, 540) to platform y at x=480
  // ═══════════════════════════════════════════════════════════════════════════
  for (let i = 1; i <= 8; i++) {
    addBlock(`D_L_P${i}`,
      bezierCurve(p(480, Y.DN_MAIN), p(480, PLAT_Ys[i-1])),
      "lead", "station")
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  RIGHT THROAT LEAD CURVES — PF1–PF8 back to UP/DN MAIN
  // ═══════════════════════════════════════════════════════════════════════════
  for (let i = 1; i <= 8; i++) {
    addBlock(`R_U_L_P${i}`,
      bezierCurve(p(1200, PLAT_Ys[i-1]), p(1200, Y.UP_MAIN)),
      "lead", "station")
    addBlock(`R_D_L_P${i}`,
      bezierCurve(p(1200, PLAT_Ys[i-1]), p(1200, Y.DN_MAIN)),
      "lead", "station")
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  SCISSORS CROSSOVERS (station throat)
  // ═══════════════════════════════════════════════════════════════════════════
  addBlock("XOVER_U2D", bezierCurve(p(370, Y.UP_MAIN), p(460, Y.DN_MAIN)), "crossover", "station")
  addBlock("XOVER_D2U", bezierCurve(p(460, Y.DN_MAIN), p(370, Y.UP_MAIN)), "crossover", "station")
  addBlock("R_XOVER_U2D", bezierCurve(p(1230, Y.UP_MAIN), p(1330, Y.DN_MAIN)), "crossover", "station")
  addBlock("R_XOVER_D2U", bezierCurve(p(1330, Y.DN_MAIN), p(1230, Y.UP_MAIN)), "crossover", "station")

  // ═══════════════════════════════════════════════════════════════════════════
  //  UPPER LOCO YARD  y=70,95,120,145  connected to UP MAIN at x=250
  //  UY_LEAD: bezier from (250, 100) down to (450, 200) as per spec
  // ═══════════════════════════════════════════════════════════════════════════
  addBlock("UY_LEAD", bezierCurve(p(250, 100), p(320, Y.UP_MAIN)), "lead", "upper_yard")
  addBlock("UY_S1",   straight(p(50, Y.UY1), p(450, Y.UY1)), "yard", "upper_yard")
  addBlock("UY_S2",   straight(p(50, Y.UY2), p(450, Y.UY2)), "yard", "upper_yard")
  addBlock("UY_S3",   straight(p(50, Y.UY3), p(450, Y.UY3)), "yard", "upper_yard")
  addBlock("UY_S4",   straight(p(50, Y.UY4), p(450, Y.UY4)), "yard", "upper_yard")
  // Ladder turnout leads within upper yard
  addBlock("UY_L1",   bezierCurve(p(450, Y.UY1), p(450, 100)), "lead", "upper_yard")
  addBlock("UY_L2",   bezierCurve(p(450, Y.UY2), p(450, 100)), "lead", "upper_yard")
  addBlock("UY_L3",   bezierCurve(p(450, Y.UY3), p(450, 100)), "lead", "upper_yard")
  addBlock("UY_L4",   bezierCurve(p(450, Y.UY4), p(450, 100)), "lead", "upper_yard")
  // Upper yard headshunt (vertical connector)
  addBlock("UY_HS",   straight(p(450, Y.UY1), p(450, Y.UY4)), "headshunt", "upper_yard")

  // ═══════════════════════════════════════════════════════════════════════════
  //  MIDDLE SIDINGS  — 10 sidings between DN MAIN and lower yard
  //  Single lead from (450, 700) curves up to (480, 540) = DN MAIN left throat
  // ═══════════════════════════════════════════════════════════════════════════
  const MID_Ys = [Y.CS1,Y.CS2,Y.CS3,Y.MT1,Y.MT2,Y.LH1,Y.LH2,Y.REC,Y.GD1,Y.GD2]
  const MID_IDs = ["CS1","CS2","CS3","MT1","MT2","LH1","LH2","REC","GD1","GD2"]

  // Lead track connecting mid-sidings to DN main
  addBlock("MID_LEAD", bezierCurve(p(430, 700), p(480, Y.DN_MAIN)), "lead", "station")

  // Each siding runs x=480 to x=1450 (exits right approach for goods lines)
  for (let i = 0; i < 10; i++) {
    const id = MID_IDs[i]
    const y  = MID_Ys[i]
    const xEnd = (id === "GD1" || id === "GD2") ? 1800 : 1450
    addBlock(`MS_${id}`, straight(p(480, y), p(xEnd, y)), "yard", "station")
    // Ladder lead from siding to mid lead
    addBlock(`MS_L_${id}`, bezierCurve(p(480, y), p(480, Y.DN_MAIN)), "lead", "station")
  }

  // Loco Holding 1+2 also connect to upper yard via a curve from (450,710) up to (250,130)
  addBlock("LH_TO_UY", bezierCurve(p(450, 710), p(250, 130)), "lead", "upper_yard")

  // Reception Line also connects to Carriage Stables via a short horizontal connector
  addBlock("REC_CS_LINK", straight(p(480, Y.REC), p(480, Y.CS1)), "lead", "station")

  // ═══════════════════════════════════════════════════════════════════════════
  //  LOWER YARD  y=880,905,930,955  connected to DN MAIN at x=250
  //  Lead from (250, 910) up to (450, 540)
  // ═══════════════════════════════════════════════════════════════════════════
  addBlock("LY_LEAD", bezierCurve(p(250, 910), p(430, Y.DN_MAIN)), "lead", "lower_yard")
  addBlock("LY_S1",   straight(p(50, Y.LY1), p(450, Y.LY1)), "yard", "lower_yard")
  addBlock("LY_S2",   straight(p(50, Y.LY2), p(450, Y.LY2)), "yard", "lower_yard")
  addBlock("LY_S3",   straight(p(50, Y.LY3), p(450, Y.LY3)), "yard", "lower_yard")
  addBlock("LY_S4",   straight(p(50, Y.LY4), p(450, Y.LY4)), "yard", "lower_yard")
  addBlock("LY_L1",   bezierCurve(p(450, Y.LY1), p(450, 910)), "lead", "lower_yard")
  addBlock("LY_L2",   bezierCurve(p(450, Y.LY2), p(450, 910)), "lead", "lower_yard")
  addBlock("LY_L3",   bezierCurve(p(450, Y.LY3), p(450, 910)), "lead", "lower_yard")
  addBlock("LY_L4",   bezierCurve(p(450, Y.LY4), p(450, 910)), "lead", "lower_yard")
  addBlock("LY_HS",   straight(p(450, Y.LY1), p(450, Y.LY4)), "headshunt", "lower_yard")

  // ═══════════════════════════════════════════════════════════════════════════
  //  BUFFER STOPS — every siding dead-end gets a buffer-stop block
  // ═══════════════════════════════════════════════════════════════════════════
  for (let i = 1; i <= 4; i++) {
    addBlock(`UY_BS${i}`, bufferStop(50, [Y.UY1,Y.UY2,Y.UY3,Y.UY4][i-1]), "headshunt", "upper_yard")
  }
  for (let i = 1; i <= 4; i++) {
    addBlock(`LY_BS${i}`, bufferStop(50, [Y.LY1,Y.LY2,Y.LY3,Y.LY4][i-1]), "headshunt", "lower_yard")
  }
  // Mid-siding buffer stops at right end (non-goods)
  const midNoGoods = MID_IDs.filter(id => id !== "GD1" && id !== "GD2")
  for (const id of midNoGoods) {
    addBlock(`MS_BS_${id}`, bufferStop(1450, MID_Ys[MID_IDs.indexOf(id)]), "headshunt", "station")
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  POINTS
  // ═══════════════════════════════════════════════════════════════════════════
  function addPoint(id: string, at: Pt, nTip: Pt, rTip: Pt) {
    points[id] = { id, at, normalTip: nTip, reverseTip: rTip, state: "NORMAL", moving: false, lockedBy: null }
  }

  // Left throat UP — fans into PF1-8 from UP MAIN
  addPoint("PU_A", p(480, Y.UP_MAIN), p(512, Y.UP_MAIN), p(512, Y.PF4))
  addPoint("PU_B", p(480, Y.UP_MAIN), p(512, Y.PF3),     p(512, Y.PF1))
  addPoint("PU_C", p(480, Y.UP_MAIN), p(512, Y.PF5),     p(512, Y.PF8))
  addPoint("PU_X", p(380, Y.UP_MAIN), p(412, Y.UP_MAIN), p(412, Y.DN_MAIN))

  // Left throat DN — fans into PF1-8 from DN MAIN
  addPoint("PD_A", p(480, Y.DN_MAIN), p(512, Y.DN_MAIN), p(512, Y.PF5))
  addPoint("PD_B", p(480, Y.DN_MAIN), p(512, Y.PF6),     p(512, Y.PF8))
  addPoint("PD_C", p(480, Y.DN_MAIN), p(512, Y.PF4),     p(512, Y.PF1))
  addPoint("PD_X", p(380, Y.DN_MAIN), p(412, Y.DN_MAIN), p(412, Y.UP_MAIN))

  // Right throat UP
  addPoint("RU_A", p(1200, Y.UP_MAIN), p(1168, Y.UP_MAIN), p(1168, Y.PF4))
  addPoint("RU_B", p(1200, Y.UP_MAIN), p(1168, Y.PF3),     p(1168, Y.PF1))
  addPoint("RU_C", p(1200, Y.UP_MAIN), p(1168, Y.PF5),     p(1168, Y.PF8))
  addPoint("RU_X", p(1280, Y.UP_MAIN), p(1312, Y.UP_MAIN), p(1312, Y.DN_MAIN))

  // Right throat DN
  addPoint("RD_A", p(1200, Y.DN_MAIN), p(1168, Y.DN_MAIN), p(1168, Y.PF5))
  addPoint("RD_B", p(1200, Y.DN_MAIN), p(1168, Y.PF6),     p(1168, Y.PF8))
  addPoint("RD_C", p(1200, Y.DN_MAIN), p(1168, Y.PF4),     p(1168, Y.PF1))
  addPoint("RD_X", p(1280, Y.DN_MAIN), p(1312, Y.DN_MAIN), p(1312, Y.UP_MAIN))

  // Upper yard
  addPoint("UY_IN", p(320, Y.UP_MAIN), p(352, Y.UP_MAIN), p(352, 100))
  addPoint("UY_P1", p(450, 100), p(450, Y.UY1), p(450, Y.UY2))
  addPoint("UY_P2", p(450, 100), p(450, Y.UY3), p(450, Y.UY4))

  // Middle sidings → DN MAIN
  addPoint("MS_IN", p(480, Y.DN_MAIN), p(480, Y.DN_MAIN - 12), p(480, 700))
  addPoint("MS_P1", p(480, 700), p(480, Y.CS1), p(480, Y.GD2))

  // Lower yard
  addPoint("LY_IN", p(430, Y.DN_MAIN), p(430, Y.DN_MAIN + 12), p(430, 910))
  addPoint("LY_P1", p(450, 910), p(450, Y.LY1), p(450, Y.LY2))
  addPoint("LY_P2", p(450, 910), p(450, Y.LY3), p(450, Y.LY4))

  // ═══════════════════════════════════════════════════════════════════════════
  //  SIGNALS
  // ═══════════════════════════════════════════════════════════════════════════
  function addSig(id: string, at: Pt, dir: "UP"|"DOWN", kind: SignalDef["kind"]) {
    signals[id] = { id, at, dir, kind, facingAngle: dir === "UP" ? 0 : Math.PI }
  }

  // Main line approach (left)
  addSig("DL_UP", p(60,  Y.UP_MAIN - 18), "UP",   "distant")
  addSig("HL_UP", p(240, Y.UP_MAIN - 18), "UP",   "home")
  addSig("DL_DN", p(1740,Y.DN_MAIN + 18), "DOWN", "distant")
  addSig("HL_DN", p(1560,Y.DN_MAIN + 18), "DOWN", "home")

  // Exit signals
  addSig("XR_UP", p(1560, Y.UP_MAIN - 18), "UP",   "home")
  addSig("XR_DN", p(240,  Y.DN_MAIN + 18), "DOWN", "home")

  // Platform starters (right end of each platform)
  for (let i = 1; i <= 8; i++) {
    addSig(`P${i}_OUT`, p(1205, PLAT_Ys[i-1] - 14), "UP",   "starter")
    addSig(`P${i}_IN`,  p(475,  PLAT_Ys[i-1] - 14), "DOWN", "starter")
  }

  // Upper yard shunt signals (one per siding throat)
  addSig("UY_SH1", p(455, Y.UY1 - 12), "UP", "shunt")
  addSig("UY_SH2", p(455, Y.UY2 - 12), "UP", "shunt")
  addSig("UY_SH3", p(455, Y.UY3 - 12), "UP", "shunt")
  addSig("UY_SH4", p(455, Y.UY4 - 12), "UP", "shunt")

  // Middle sidings shunt signals
  for (let i = 0; i < 10; i++) {
    addSig(`MS_SH${i+1}`, p(485, MID_Ys[i] - 10), "UP", "shunt")
  }

  // Lower yard shunt signals
  addSig("LY_SH1", p(455, Y.LY1 - 12), "UP", "shunt")
  addSig("LY_SH2", p(455, Y.LY2 - 12), "UP", "shunt")
  addSig("LY_SH3", p(455, Y.LY3 - 12), "UP", "shunt")
  addSig("LY_SH4", p(455, Y.LY4 - 12), "UP", "shunt")

  // ═══════════════════════════════════════════════════════════════════════════
  //  PLATFORMS metadata
  // ═══════════════════════════════════════════════════════════════════════════
  const platforms: PlatformDef[] = []
  const platLenM = [240,250,300,360,360,300,250,240]
  for (let i = 1; i <= 8; i++) {
    platforms.push({
      id: `P${i}`, index: i, blockId: `PLAT_${i}`,
      y: PLAT_Ys[i-1], xStart: 480, xEnd: 1200,
      lengthM: platLenM[i-1], isMain: i === 4 || i === 5,
    })
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  YARD SIDINGS metadata
  // ═══════════════════════════════════════════════════════════════════════════
  const yardSidings: YardSidingDef[] = [
    { id:"UY1", label:"Loco Stable 1", blockId:"UY_S1", section:"upper_yard", y:Y.UY1, xStart:50, xEnd:450, purpose:"loco_stable" },
    { id:"UY2", label:"Loco Stable 2", blockId:"UY_S2", section:"upper_yard", y:Y.UY2, xStart:50, xEnd:450, purpose:"loco_stable" },
    { id:"UY3", label:"Loco Stable 3", blockId:"UY_S3", section:"upper_yard", y:Y.UY3, xStart:50, xEnd:450, purpose:"loco_stable" },
    { id:"UY4", label:"Holding Line",  blockId:"UY_S4", section:"upper_yard", y:Y.UY4, xStart:50, xEnd:450, purpose:"holding"     },
    { id:"CS1", label:"Carriage Stable 1", blockId:"MS_CS1", section:"lower_yard", y:Y.CS1, xStart:480, xEnd:1450, purpose:"carriage_stable" },
    { id:"CS2", label:"Carriage Stable 2", blockId:"MS_CS2", section:"lower_yard", y:Y.CS2, xStart:480, xEnd:1450, purpose:"carriage_stable" },
    { id:"CS3", label:"Carriage Stable 3", blockId:"MS_CS3", section:"lower_yard", y:Y.CS3, xStart:480, xEnd:1450, purpose:"carriage_stable" },
    { id:"MT1", label:"Maintenance 1", blockId:"MS_MT1",   section:"lower_yard", y:Y.MT1, xStart:480, xEnd:1450, purpose:"maintenance"     },
    { id:"MT2", label:"Maintenance 2", blockId:"MS_MT2",   section:"lower_yard", y:Y.MT2, xStart:480, xEnd:1450, purpose:"maintenance"     },
    { id:"LH1", label:"Loco Holding 1",blockId:"MS_LH1",  section:"lower_yard", y:Y.LH1, xStart:480, xEnd:1450, purpose:"loco_stable"     },
    { id:"LH2", label:"Loco Holding 2",blockId:"MS_LH2",  section:"lower_yard", y:Y.LH2, xStart:480, xEnd:1450, purpose:"loco_stable"     },
    { id:"REC", label:"Reception Line",blockId:"MS_REC",  section:"lower_yard", y:Y.REC, xStart:480, xEnd:1450, purpose:"holding"          },
    { id:"GD1", label:"Goods Line 1",  blockId:"MS_GD1",  section:"lower_yard", y:Y.GD1, xStart:480, xEnd:1800, purpose:"goods"           },
    { id:"GD2", label:"Goods Line 2",  blockId:"MS_GD2",  section:"lower_yard", y:Y.GD2, xStart:480, xEnd:1800, purpose:"goods"           },
    { id:"LY1", label:"Reception Siding", blockId:"LY_S1", section:"lower_yard", y:Y.LY1, xStart:50, xEnd:450, purpose:"holding"         },
    { id:"LY2", label:"Goods Holding",    blockId:"LY_S2", section:"lower_yard", y:Y.LY2, xStart:50, xEnd:450, purpose:"goods"           },
    { id:"LY3", label:"Maintenance Bay",  blockId:"LY_S3", section:"lower_yard", y:Y.LY3, xStart:50, xEnd:450, purpose:"maintenance"     },
    { id:"LY4", label:"ETS / Fuel Road",  blockId:"LY_S4", section:"lower_yard", y:Y.LY4, xStart:50, xEnd:450, purpose:"loco_stable"     },
  ]

  // ═══════════════════════════════════════════════════════════════════════════
  //  ROUTES — kept minimal/correct. Full arrival+departure for PF3–PF5 default.
  // ═══════════════════════════════════════════════════════════════════════════
  const routes: Record<string, RouteDef> = {}

  function buildRoute(
    id: string, kind: RouteDef["kind"], platform: number, dir: "UP"|"DOWN",
    chain: string[], pts: RouteDef["points"],
  ) {
    // build flat poly by chaining block midpoints
    const allPts: Pt[] = []
    for (const bid of chain) {
      const blk = blocks[bid]
      if (!blk) continue
      const bpts = blk.poly.pts
      if (allPts.length > 0) {
        const last = allPts[allPts.length - 1]
        const first = bpts[0]
        if (Math.abs(last.x - first.x) > 0.1 || Math.abs(last.y - first.y) > 0.1) allPts.push({ ...first })
      } else {
        allPts.push({ ...bpts[0] })
      }
      for (let i = 1; i < bpts.length; i++) allPts.push({ ...bpts[i] })
    }
    const poly = makePolyline(allPts)
    const ranges: RouteDef["ranges"] = []
    let s = 0
    for (const bid of chain) {
      const blk = blocks[bid]
      if (!blk) continue
      const start = s
      s += blk.poly.length
      ranges.push({ blockId: bid, start, end: s })
    }
    const platRange = ranges.find(r => r.blockId === `PLAT_${platform}`)
    const stopS = platRange
      ? platRange.start + (platRange.end - platRange.start) * (dir === "UP" ? 0.6 : 0.4)
      : undefined
    routes[id] = { id, kind, platform, from: chain[0], to: chain[chain.length-1], dir, blocks: chain, points: pts, poly, ranges, stopS }
  }

  // Arrivals UP (trains enter from west, stop at platforms)
  for (let k = 1; k <= 8; k++) {
    buildRoute(`ARR_U_P${k}`, "ARR", k, "UP",
      ["AL_UP1","AL_UP2","U_TH_A","U_TH_B",`U_L_P${k}`,`PLAT_${k}`],
      [{id:"PU_A",state:"NORMAL"}])
  }
  // Departures UP (trains leave east from platforms)
  for (let k = 1; k <= 8; k++) {
    buildRoute(`DEP_U_P${k}`, "DEP", k, "UP",
      [`PLAT_${k}`,`R_U_L_P${k}`,"R_U_TH_B","R_U_TH_A","AR_UP1","AR_UP2"],
      [{id:"RU_A",state:"NORMAL"}])
  }
  // Arrivals DN (trains enter from east)
  for (let k = 1; k <= 8; k++) {
    buildRoute(`ARR_D_P${k}`, "ARR", k, "DOWN",
      ["AR_DN2","AR_DN1","R_D_TH_A","R_D_TH_B",`R_D_L_P${k}`,`PLAT_${k}`],
      [{id:"RD_A",state:"NORMAL"}])
  }
  // Departures DN (trains leave west from platforms)
  for (let k = 1; k <= 8; k++) {
    buildRoute(`DEP_D_P${k}`, "DEP", k, "DOWN",
      [`PLAT_${k}`,`D_L_P${k}`,"D_TH_B","D_TH_A","AL_DN2","AL_DN1"],
      [{id:"PD_A",state:"NORMAL"}])
  }
  // Through routes
  buildRoute("THRU_UP","THRU",0,"UP",
    ["AL_UP1","AL_UP2","U_TH_A","U_TH_B","THRU_UP","R_U_TH_B","R_U_TH_A","AR_UP1","AR_UP2"],
    [{id:"PU_A",state:"NORMAL"},{id:"RU_A",state:"NORMAL"}])
  buildRoute("THRU_DN","THRU",0,"DOWN",
    ["AR_DN2","AR_DN1","R_D_TH_A","R_D_TH_B","THRU_DN","D_TH_B","D_TH_A","AL_DN2","AL_DN1"],
    [{id:"RD_A",state:"NORMAL"},{id:"PD_A",state:"NORMAL"}])

  // Finalise block lengths
  for (const id in blocks) blocks[id].length = blocks[id].poly.length

  return {
    width: CANVAS_W, height: CANVAS_H,
    upMainY: Y.UP_MAIN, dnMainY: Y.DN_MAIN,
    blocks, points, signals, platforms, yardSidings, routes,
  }
}
