import type { Block, PointDef, SignalDef, PlatformDef, Layout, RouteDef, YardSidingDef } from "./types"
import type { Pt } from "./geometry"
import { makePolyline, orientChain, smoothLead } from "./geometry"

// ─────────────────────────────────────────────────────────────────
//  WORLD DIMENSIONS
//  Width: 4800  (extra room for yards left+right of station)
//  Height: 1400 (upper yard top ~0–280, station 300–780, lower yard 800–1380)
// ─────────────────────────────────────────────────────────────────
export function buildLayout(): Layout {
  const W = 4800
  const H = 1400

  // ── Station main line Y values ──────────────────────────────────
  const UP_MAIN_Y = 390   // UP main (rightbound) — centre of station
  const DN_MAIN_Y = 590   // DN main (leftbound)

  // ── Platform Y values (station, 8 platforms) ────────────────────
  // Platforms 1–4 above UP main, 5–8 below DN main
  const PLAT_Y: Record<number, number> = {
    1: 200,  // top loop
    2: 250,
    3: 310,
    4: 360,  // adjacent UP main
    5: 620,  // adjacent DN main
    6: 670,
    7: 730,
    8: 780,  // bottom loop
  }

  // ── Upper yard Y values ─────────────────────────────────────────
  const UY = {
    LEAD_IN:  120,   // yard entry lead off UP main
    S1: 30,
    S2: 65,
    S3: 100,
    S4: 130,
    HEADSHUNT: 160,
  }

  // ── Lower yard Y values ─────────────────────────────────────────
  const LY = {
    LEAD_IN:  880,   // yard entry lead off DN main
    S1:  920,
    S2:  965,
    S3: 1010,
    S4: 1055,
    S5: 1100,
    S6: 1145,
    S7: 1190,
    S8: 1235,
    HEADSHUNT: 1270,
    GOODS1: 1310,
    GOODS2: 1350,
  }

  // ── Station platform X extents ──────────────────────────────────
  const PLAT_X_START = 1640
  const PLAT_X_END   = 2560

  // ── Left ladder X positions (station west throat) ───────────────
  const LX = {
    ENTRY:  760,   // outermost approach → throat start
    A:      920,   // first divergence
    B:     1050,
    C:     1160,
    D:     1280,
    XOVER: 1400,   // scissors crossover x
  }

  // ── Right ladder X positions (station east throat) ──────────────
  const RX = {
    XOVER: 2720,
    D:     2840,
    C:     2960,
    B:     3070,
    A:     3200,
    ENTRY: 3360,
  }

  // ── Upper yard X extents ────────────────────────────────────────
  const UYX = {
    START:  900,
    END:   1540,
    HEADSHUNT_END: 850,
    LADDER_X1: 960,
    LADDER_X2: 1000,
    LADDER_X3: 1040,
    LADDER_X4: 1080,
  }

  // ── Lower yard X extents ────────────────────────────────────────
  const LYX = {
    START:  900,
    END:   3800,
    SIDING_END: 3760,
    LADDER_L1: 960,
    LADDER_L2: 1010,
    LADDER_L3: 1060,
    LADDER_L4: 1110,
    LADDER_L5: 1160,
    LADDER_L6: 1210,
    LADDER_L7: 1260,
    LADDER_L8: 1310,
    LADDER_R1: 3840,
    HEADSHUNT: 3840,
  }

  const p = (x: number, y: number): Pt => ({ x, y })

  const blocks: Record<string, Block> = {}
  const points: Record<string, PointDef> = {}
  const signals: Record<string, SignalDef> = {}

  function addBlock(
    id: string,
    pts: Pt[],
    kind: Block["kind"],
    extra?: Partial<Block>,
  ) {
    blocks[id] = {
      id,
      poly: makePolyline(pts),
      length: 0,
      kind,
      occupied: false,
      lockedBy: null,
      ...extra,
    }
  }

  // ═══════════════════════════════════════════════════════════════
  //  APPROACH BLOCKS  (west and east of station)
  // ═══════════════════════════════════════════════════════════════
  addBlock("AL_UP1", [p(0,   UP_MAIN_Y), p(380, UP_MAIN_Y)], "approach", { section: "station" })
  addBlock("AL_UP2", [p(380, UP_MAIN_Y), p(760, UP_MAIN_Y)], "approach", { section: "station" })
  addBlock("AL_DN1", [p(0,   DN_MAIN_Y), p(380, DN_MAIN_Y)], "approach", { section: "station" })
  addBlock("AL_DN2", [p(380, DN_MAIN_Y), p(760, DN_MAIN_Y)], "approach", { section: "station" })

  addBlock("AR_UP1", [p(RX.ENTRY, UP_MAIN_Y), p(4420, UP_MAIN_Y)], "approach", { section: "station" })
  addBlock("AR_UP2", [p(4420,     UP_MAIN_Y), p(W,    UP_MAIN_Y)], "approach", { section: "station" })
  addBlock("AR_DN1", [p(RX.ENTRY, DN_MAIN_Y), p(4420, DN_MAIN_Y)], "approach", { section: "station" })
  addBlock("AR_DN2", [p(4420,     DN_MAIN_Y), p(W,    DN_MAIN_Y)], "approach", { section: "station" })

  // ═══════════════════════════════════════════════════════════════
  //  LEFT THROAT  — UP ladder (UP train arrives from west → plat 1–4)
  //  PU_A: NORMAL=straight (→ P4 / THRU), REVERSE=diverge up for P3/P2/P1
  //  PU_B: NORMAL=P3, REVERSE=diverge further for P2/P1
  //  PU_C: NORMAL=P2, REVERSE=P1
  //  PU_X: NORMAL=P4 straight, REVERSE=crossover to DN side
  // ═══════════════════════════════════════════════════════════════
  addBlock("U_TH_A",  [p(LX.ENTRY, UP_MAIN_Y), p(LX.A,   UP_MAIN_Y)], "throat", { section: "station" })
  addBlock("U_MID_AB",smoothLead(p(LX.A, UP_MAIN_Y), p(LX.B, PLAT_Y[3])), "lead", { section: "station" })
  addBlock("U_TH_B",  [p(LX.B, PLAT_Y[3]), p(LX.C, PLAT_Y[3])], "throat", { section: "station" })
  addBlock("U_MID_BC",smoothLead(p(LX.B, PLAT_Y[3]), p(LX.C, PLAT_Y[2])), "lead", { section: "station" })
  addBlock("U_TH_C",  [p(LX.C, PLAT_Y[2]), p(LX.D, PLAT_Y[2])], "throat", { section: "station" })
  addBlock("U_L_P2",  smoothLead(p(LX.C, PLAT_Y[2]), p(PLAT_X_START, PLAT_Y[2])), "lead", { section: "station" })
  addBlock("U_L_P1",  smoothLead(p(LX.D, PLAT_Y[2]), p(PLAT_X_START, PLAT_Y[1])), "lead", { section: "station" })
  addBlock("U_L_P3",  smoothLead(p(LX.C, PLAT_Y[3]), p(PLAT_X_START, PLAT_Y[3])), "lead", { section: "station" })
  addBlock("U_L_P4",  smoothLead(p(LX.XOVER, UP_MAIN_Y), p(PLAT_X_START, PLAT_Y[4])), "lead", { section: "station" })
  addBlock("U_TH_D",  [p(LX.A, UP_MAIN_Y), p(LX.XOVER, UP_MAIN_Y)], "throat", { section: "station" })
  addBlock("U_TH_X",  [p(LX.D, PLAT_Y[2]), p(LX.XOVER, PLAT_Y[2])], "throat", { section: "station" })

  // ═══════════════════════════════════════════════════════════════
  //  LEFT THROAT  — DN ladder (DN train departs left → exits west)
  //  PD_A: NORMAL=P5 straight (DN main), REVERSE=diverge for P6/P7/P8
  //  PD_B: NORMAL=P6, REVERSE=P7/P8
  //  PD_C: NORMAL=P7, REVERSE=P8
  //  PD_X: NORMAL=P5, REVERSE=crossover to UP side
  // ═══════════════════════════════════════════════════════════════
  addBlock("D_TH_A",  [p(LX.ENTRY, DN_MAIN_Y), p(LX.A,   DN_MAIN_Y)], "throat", { section: "station" })
  addBlock("D_MID_AB",smoothLead(p(LX.A, DN_MAIN_Y), p(LX.B, PLAT_Y[6])), "lead", { section: "station" })
  addBlock("D_TH_B",  [p(LX.B, PLAT_Y[6]), p(LX.C, PLAT_Y[6])], "throat", { section: "station" })
  addBlock("D_MID_BC",smoothLead(p(LX.B, PLAT_Y[6]), p(LX.C, PLAT_Y[7])), "lead", { section: "station" })
  addBlock("D_TH_C",  [p(LX.C, PLAT_Y[7]), p(LX.D, PLAT_Y[7])], "throat", { section: "station" })
  addBlock("D_L_P7",  smoothLead(p(LX.C, PLAT_Y[7]), p(PLAT_X_START, PLAT_Y[7])), "lead", { section: "station" })
  addBlock("D_L_P8",  smoothLead(p(LX.D, PLAT_Y[7]), p(PLAT_X_START, PLAT_Y[8])), "lead", { section: "station" })
  addBlock("D_L_P6",  smoothLead(p(LX.C, PLAT_Y[6]), p(PLAT_X_START, PLAT_Y[6])), "lead", { section: "station" })
  addBlock("D_L_P5",  smoothLead(p(LX.XOVER, DN_MAIN_Y), p(PLAT_X_START, PLAT_Y[5])), "lead", { section: "station" })
  addBlock("D_TH_D",  [p(LX.A, DN_MAIN_Y), p(LX.XOVER, DN_MAIN_Y)], "throat", { section: "station" })
  addBlock("D_TH_X",  [p(LX.D, PLAT_Y[7]), p(LX.XOVER, PLAT_Y[7])], "throat", { section: "station" })

  // ═══════════════════════════════════════════════════════════════
  //  SCISSORS CROSSOVER at station west throat
  // ═══════════════════════════════════════════════════════════════
  addBlock("XOVER_U2D", smoothLead(p(LX.XOVER, UP_MAIN_Y), p(LX.XOVER + 80, DN_MAIN_Y)), "crossover", { section: "station" })
  addBlock("XOVER_D2U", smoothLead(p(LX.XOVER + 80, DN_MAIN_Y), p(LX.XOVER, UP_MAIN_Y)), "crossover", { section: "station" })

  // ═══════════════════════════════════════════════════════════════
  //  PLATFORMS  1–8
  // ═══════════════════════════════════════════════════════════════
  for (let i = 1; i <= 8; i++) {
    addBlock(`PLAT_${i}`, [p(PLAT_X_START, PLAT_Y[i]), p(PLAT_X_END, PLAT_Y[i])], "platform", { section: "station" })
  }

  // ═══════════════════════════════════════════════════════════════
  //  RIGHT THROAT  — mirrors of left (UP departures, DN arrivals)
  // ═══════════════════════════════════════════════════════════════
  // UP side mirror:
  addBlock("R_U_L_P4",  smoothLead(p(PLAT_X_END, PLAT_Y[4]), p(RX.XOVER,  UP_MAIN_Y)), "lead",   { section: "station" })
  addBlock("R_U_TH_D",  [p(RX.XOVER, UP_MAIN_Y), p(RX.D,    UP_MAIN_Y)], "throat", { section: "station" })
  addBlock("R_U_L_P3",  smoothLead(p(PLAT_X_END, PLAT_Y[3]), p(RX.C,      PLAT_Y[3])), "lead",   { section: "station" })
  addBlock("R_U_TH_C",  [p(RX.C, PLAT_Y[3]), p(RX.B,        PLAT_Y[3])], "throat", { section: "station" })
  addBlock("R_U_MID_CB",smoothLead(p(RX.C, PLAT_Y[3]), p(RX.B, PLAT_Y[2])), "lead", { section: "station" })
  addBlock("R_U_L_P2",  smoothLead(p(PLAT_X_END, PLAT_Y[2]), p(RX.C,      PLAT_Y[2])), "lead",   { section: "station" })
  addBlock("R_U_TH_B",  [p(RX.C, PLAT_Y[2]), p(RX.B,        PLAT_Y[2])], "throat", { section: "station" })
  addBlock("R_U_TH_A",  [p(RX.B, PLAT_Y[2]), p(RX.A,        UP_MAIN_Y)], "throat", { section: "station" })
  addBlock("R_U_MID_BA",smoothLead(p(RX.B, PLAT_Y[2]), p(RX.A, UP_MAIN_Y)), "lead", { section: "station" })
  addBlock("R_U_L_P1",  smoothLead(p(PLAT_X_END, PLAT_Y[1]), p(RX.D,      PLAT_Y[2])), "lead",   { section: "station" })
  addBlock("R_U_TH_X",  [p(RX.D, PLAT_Y[2]), p(RX.C,        PLAT_Y[2])], "throat", { section: "station" })

  // DN side mirror:
  addBlock("R_D_L_P5",  smoothLead(p(PLAT_X_END, PLAT_Y[5]), p(RX.XOVER,  DN_MAIN_Y)), "lead",   { section: "station" })
  addBlock("R_D_TH_D",  [p(RX.XOVER, DN_MAIN_Y), p(RX.D,    DN_MAIN_Y)], "throat", { section: "station" })
  addBlock("R_D_L_P6",  smoothLead(p(PLAT_X_END, PLAT_Y[6]), p(RX.C,      PLAT_Y[6])), "lead",   { section: "station" })
  addBlock("R_D_TH_C",  [p(RX.C, PLAT_Y[6]), p(RX.B,        PLAT_Y[6])], "throat", { section: "station" })
  addBlock("R_D_MID_CB",smoothLead(p(RX.C, PLAT_Y[6]), p(RX.B, PLAT_Y[7])), "lead", { section: "station" })
  addBlock("R_D_L_P7",  smoothLead(p(PLAT_X_END, PLAT_Y[7]), p(RX.C,      PLAT_Y[7])), "lead",   { section: "station" })
  addBlock("R_D_TH_B",  [p(RX.C, PLAT_Y[7]), p(RX.B,        PLAT_Y[7])], "throat", { section: "station" })
  addBlock("R_D_TH_A",  [p(RX.B, PLAT_Y[7]), p(RX.A,        DN_MAIN_Y)], "throat", { section: "station" })
  addBlock("R_D_MID_BA",smoothLead(p(RX.B, PLAT_Y[7]), p(RX.A, DN_MAIN_Y)), "lead", { section: "station" })
  addBlock("R_D_L_P8",  smoothLead(p(PLAT_X_END, PLAT_Y[8]), p(RX.D,      PLAT_Y[7])), "lead",   { section: "station" })
  addBlock("R_D_TH_X",  [p(RX.D, PLAT_Y[7]), p(RX.C,        PLAT_Y[7])], "throat", { section: "station" })

  // Right crossover mirror:
  addBlock("R_XOVER_U2D", smoothLead(p(RX.XOVER, UP_MAIN_Y), p(RX.XOVER - 80, DN_MAIN_Y)), "crossover", { section: "station" })
  addBlock("R_XOVER_D2U", smoothLead(p(RX.XOVER - 80, DN_MAIN_Y), p(RX.XOVER, UP_MAIN_Y)), "crossover", { section: "station" })

  // Through-running bypasses (expresses skipping station):
  addBlock("THRU_UP", [p(LX.XOVER + 80, UP_MAIN_Y), p(RX.XOVER - 80, UP_MAIN_Y)], "mainline", { section: "station" })
  addBlock("THRU_DN", [p(RX.XOVER - 80, DN_MAIN_Y), p(LX.XOVER + 80, DN_MAIN_Y)], "mainline", { section: "station" })

  // ═══════════════════════════════════════════════════════════════
  //  UPPER YARD  (above station, connected to UP main west throat)
  //  Small loco stabling & holding yard, 4 sidings
  //  Entry via point UY_IN off AL_UP2, exit via UY_OUT
  // ═══════════════════════════════════════════════════════════════
  const UY_ENTRY_X = 540   // where yard neck joins the UP approach
  const UY_END_X   = 200   // sidings run leftward from ENTRY_X

  addBlock("UY_NECK",  smoothLead(p(UY_ENTRY_X, UP_MAIN_Y), p(UY_ENTRY_X - 60, UY.LEAD_IN)), "lead", { section: "upper_yard" })
  addBlock("UY_LEAD",  [p(UY_ENTRY_X - 60, UY.LEAD_IN), p(UYX.LADDER_X4, UY.LEAD_IN)], "yard", { section: "upper_yard" })
  addBlock("UY_TH1",   [p(UYX.LADDER_X1, UY.S4), p(UYX.LADDER_X4, UY.S4)], "throat", { section: "upper_yard" })
  addBlock("UY_L_S1",  smoothLead(p(UYX.LADDER_X1, UY.S4), p(UYX.LADDER_X1, UY.S1)), "lead", { section: "upper_yard" })
  addBlock("UY_L_S2",  smoothLead(p(UYX.LADDER_X2, UY.S4), p(UYX.LADDER_X2, UY.S2)), "lead", { section: "upper_yard" })
  addBlock("UY_L_S3",  smoothLead(p(UYX.LADDER_X3, UY.S4), p(UYX.LADDER_X3, UY.S3)), "lead", { section: "upper_yard" })
  addBlock("UY_S1",    [p(UYX.LADDER_X1, UY.S1), p(UYX.END, UY.S1)], "yard", { section: "upper_yard" })
  addBlock("UY_S2",    [p(UYX.LADDER_X2, UY.S2), p(UYX.END, UY.S2)], "yard", { section: "upper_yard" })
  addBlock("UY_S3",    [p(UYX.LADDER_X3, UY.S3), p(UYX.END, UY.S3)], "yard", { section: "upper_yard" })
  addBlock("UY_S4",    [p(UYX.LADDER_X4, UY.S4), p(UYX.END, UY.S4)], "yard", { section: "upper_yard" })
  addBlock("UY_HS",    [p(UYX.HEADSHUNT_END, UY.S1), p(UYX.HEADSHUNT_END, UY.S4)], "headshunt", { section: "upper_yard" })

  // ═══════════════════════════════════════════════════════════════
  //  LOWER YARD  (below station, connected to DN main left throat)
  //  Large depot/yard with 8 sidings + 2 goods lines
  //  Left entry: LY_NECK (off D_TH_A)
  // ═══════════════════════════════════════════════════════════════
  const LY_ENTRY_X = 540
  const LY_END_X   = LYX.SIDING_END

  addBlock("LY_NECK",  smoothLead(p(LY_ENTRY_X, DN_MAIN_Y), p(LY_ENTRY_X - 60, LY.LEAD_IN)), "lead",  { section: "lower_yard" })
  addBlock("LY_LEAD",  [p(LY_ENTRY_X - 60, LY.LEAD_IN), p(LYX.LADDER_L8, LY.LEAD_IN)], "yard", { section: "lower_yard" })

  // Ladder points lead down to sidings
  addBlock("LY_L_S1",  smoothLead(p(LYX.LADDER_L1, LY.LEAD_IN), p(LYX.LADDER_L1, LY.S1)), "lead", { section: "lower_yard" })
  addBlock("LY_L_S2",  smoothLead(p(LYX.LADDER_L2, LY.LEAD_IN), p(LYX.LADDER_L2, LY.S2)), "lead", { section: "lower_yard" })
  addBlock("LY_L_S3",  smoothLead(p(LYX.LADDER_L3, LY.LEAD_IN), p(LYX.LADDER_L3, LY.S3)), "lead", { section: "lower_yard" })
  addBlock("LY_L_S4",  smoothLead(p(LYX.LADDER_L4, LY.LEAD_IN), p(LYX.LADDER_L4, LY.S4)), "lead", { section: "lower_yard" })
  addBlock("LY_L_S5",  smoothLead(p(LYX.LADDER_L5, LY.LEAD_IN), p(LYX.LADDER_L5, LY.S5)), "lead", { section: "lower_yard" })
  addBlock("LY_L_S6",  smoothLead(p(LYX.LADDER_L6, LY.LEAD_IN), p(LYX.LADDER_L6, LY.S6)), "lead", { section: "lower_yard" })
  addBlock("LY_L_S7",  smoothLead(p(LYX.LADDER_L7, LY.LEAD_IN), p(LYX.LADDER_L7, LY.S7)), "lead", { section: "lower_yard" })
  addBlock("LY_L_S8",  smoothLead(p(LYX.LADDER_L8, LY.LEAD_IN), p(LYX.LADDER_L8, LY.S8)), "lead", { section: "lower_yard" })

  // Sidings (run east)
  addBlock("LY_S1",   [p(LYX.LADDER_L1, LY.S1), p(LY_END_X, LY.S1)], "yard", { section: "lower_yard" })
  addBlock("LY_S2",   [p(LYX.LADDER_L2, LY.S2), p(LY_END_X, LY.S2)], "yard", { section: "lower_yard" })
  addBlock("LY_S3",   [p(LYX.LADDER_L3, LY.S3), p(LY_END_X, LY.S3)], "yard", { section: "lower_yard" })
  addBlock("LY_S4",   [p(LYX.LADDER_L4, LY.S4), p(LY_END_X, LY.S4)], "yard", { section: "lower_yard" })
  addBlock("LY_S5",   [p(LYX.LADDER_L5, LY.S5), p(LY_END_X, LY.S5)], "yard", { section: "lower_yard" })
  addBlock("LY_S6",   [p(LYX.LADDER_L6, LY.S6), p(LY_END_X, LY.S6)], "yard", { section: "lower_yard" })
  addBlock("LY_S7",   [p(LYX.LADDER_L7, LY.S7), p(LY_END_X, LY.S7)], "yard", { section: "lower_yard" })
  addBlock("LY_S8",   [p(LYX.LADDER_L8, LY.S8), p(LY_END_X, LY.S8)], "yard", { section: "lower_yard" })

  // Goods/maintenance lines
  addBlock("LY_G1",   [p(LYX.LADDER_L4, LY.GOODS1), p(LY_END_X, LY.GOODS1)], "yard", { section: "lower_yard" })
  addBlock("LY_G2",   [p(LYX.LADDER_L4, LY.GOODS2), p(LY_END_X, LY.GOODS2)], "yard", { section: "lower_yard" })
  addBlock("LY_L_G1", smoothLead(p(LYX.LADDER_L4, LY.LEAD_IN), p(LYX.LADDER_L4, LY.GOODS1)), "lead", { section: "lower_yard" })
  addBlock("LY_L_G2", smoothLead(p(LYX.LADDER_L4, LY.GOODS1), p(LYX.LADDER_L4, LY.GOODS2)), "lead", { section: "lower_yard" })

  // Headshunt (vertical connector at right end of yard for shunting)
  addBlock("LY_HS",   [p(LY_END_X + 40, LY.S1), p(LY_END_X + 40, LY.GOODS2)], "headshunt", { section: "lower_yard" })

  // ═══════════════════════════════════════════════════════════════
  //  POINTS — Station LEFT throat
  // ═══════════════════════════════════════════════════════════════
  // UP side (west entry):
  // PU_A: UP_MAIN Y=390 at x=LX.A  →  NORMAL: straight (→P4/THRU), REVERSE: diverge up for P3/P2/P1
  points["PU_A"] = {
    id: "PU_A", at: p(LX.A, UP_MAIN_Y),
    normalTip:  p(LX.A + 32, UP_MAIN_Y),
    reverseTip: p(LX.A + 26, PLAT_Y[3] + (UP_MAIN_Y - PLAT_Y[3]) * 0.7),
    state: "NORMAL",
  }
  // PU_B: at mid-level P3 Y  →  NORMAL: P3, REVERSE: continue up for P2/P1
  points["PU_B"] = {
    id: "PU_B", at: p(LX.B, PLAT_Y[3]),
    normalTip:  p(LX.B + 32, PLAT_Y[3]),
    reverseTip: p(LX.B + 26, PLAT_Y[3] - 14),
    state: "NORMAL",
  }
  // PU_C: at P2 level → NORMAL: P2, REVERSE: P1
  points["PU_C"] = {
    id: "PU_C", at: p(LX.C, PLAT_Y[2]),
    normalTip:  p(LX.C + 32, PLAT_Y[2]),
    reverseTip: p(LX.C + 26, PLAT_Y[2] - 14),
    state: "NORMAL",
  }
  // PU_X: crossover at LX.XOVER on UP main → NORMAL: continue (→P4), REVERSE: crossover down to DN
  points["PU_X"] = {
    id: "PU_X", at: p(LX.XOVER, UP_MAIN_Y),
    normalTip:  p(LX.XOVER + 32, UP_MAIN_Y),
    reverseTip: p(LX.XOVER + 26, UP_MAIN_Y + 14),
    state: "NORMAL",
  }

  // DN side (west departure):
  // PD_A: at LX.A on DN main → NORMAL: straight (→P5 exit), REVERSE: diverge for P6/P7/P8
  points["PD_A"] = {
    id: "PD_A", at: p(LX.A, DN_MAIN_Y),
    normalTip:  p(LX.A + 32, DN_MAIN_Y),
    reverseTip: p(LX.A + 26, DN_MAIN_Y + 14),
    state: "NORMAL",
  }
  // PD_B: P6 level → NORMAL: P6, REVERSE: P7/P8
  points["PD_B"] = {
    id: "PD_B", at: p(LX.B, PLAT_Y[6]),
    normalTip:  p(LX.B + 32, PLAT_Y[6]),
    reverseTip: p(LX.B + 26, PLAT_Y[6] + 14),
    state: "NORMAL",
  }
  // PD_C: P7 level → NORMAL: P7, REVERSE: P8
  points["PD_C"] = {
    id: "PD_C", at: p(LX.C, PLAT_Y[7]),
    normalTip:  p(LX.C + 32, PLAT_Y[7]),
    reverseTip: p(LX.C + 26, PLAT_Y[7] + 14),
    state: "NORMAL",
  }
  // PD_X: crossover on DN main → NORMAL: straight (→P5), REVERSE: cross to UP side
  points["PD_X"] = {
    id: "PD_X", at: p(LX.XOVER + 80, DN_MAIN_Y),
    normalTip:  p(LX.XOVER + 80 + 32, DN_MAIN_Y),
    reverseTip: p(LX.XOVER + 80 - 26, DN_MAIN_Y - 14),
    state: "NORMAL",
  }

  // ═══════════════════════════════════════════════════════════════
  //  POINTS — Station RIGHT throat (mirrors)
  // ═══════════════════════════════════════════════════════════════
  // UP side (east departure):
  points["RU_A"] = {
    id: "RU_A", at: p(RX.A, UP_MAIN_Y),
    normalTip:  p(RX.A - 32, UP_MAIN_Y),
    reverseTip: p(RX.A - 26, PLAT_Y[2] + (UP_MAIN_Y - PLAT_Y[2]) * 0.3),
    state: "NORMAL",
  }
  points["RU_B"] = {
    id: "RU_B", at: p(RX.B, PLAT_Y[2]),
    normalTip:  p(RX.B - 32, PLAT_Y[2]),
    reverseTip: p(RX.B - 26, PLAT_Y[2] - 14),
    state: "NORMAL",
  }
  points["RU_C"] = {
    id: "RU_C", at: p(RX.C, PLAT_Y[3]),
    normalTip:  p(RX.C - 32, PLAT_Y[3]),
    reverseTip: p(RX.C - 26, PLAT_Y[3] - 14),
    state: "NORMAL",
  }
  points["RU_X"] = {
    id: "RU_X", at: p(RX.XOVER, UP_MAIN_Y),
    normalTip:  p(RX.XOVER - 32, UP_MAIN_Y),
    reverseTip: p(RX.XOVER - 26, UP_MAIN_Y + 14),
    state: "NORMAL",
  }
  points["RU_D"] = {
    id: "RU_D", at: p(RX.D, PLAT_Y[2]),
    normalTip:  p(RX.D - 32, PLAT_Y[2]),
    reverseTip: p(RX.D - 26, PLAT_Y[2] - 14),
    state: "NORMAL",
  }

  // DN side (east arrival):
  points["RD_A"] = {
    id: "RD_A", at: p(RX.A, DN_MAIN_Y),
    normalTip:  p(RX.A - 32, DN_MAIN_Y),
    reverseTip: p(RX.A - 26, DN_MAIN_Y + 14),
    state: "NORMAL",
  }
  points["RD_B"] = {
    id: "RD_B", at: p(RX.B, PLAT_Y[7]),
    normalTip:  p(RX.B - 32, PLAT_Y[7]),
    reverseTip: p(RX.B - 26, PLAT_Y[7] + 14),
    state: "NORMAL",
  }
  points["RD_C"] = {
    id: "RD_C", at: p(RX.C, PLAT_Y[6]),
    normalTip:  p(RX.C - 32, PLAT_Y[6]),
    reverseTip: p(RX.C - 26, PLAT_Y[6] + 14),
    state: "NORMAL",
  }
  points["RD_X"] = {
    id: "RD_X", at: p(RX.XOVER - 80, DN_MAIN_Y),
    normalTip:  p(RX.XOVER - 80 + 32, DN_MAIN_Y),
    reverseTip: p(RX.XOVER - 80 - 26, DN_MAIN_Y - 14),
    state: "NORMAL",
  }
  points["RD_D"] = {
    id: "RD_D", at: p(RX.D, PLAT_Y[7]),
    normalTip:  p(RX.D - 32, PLAT_Y[7]),
    reverseTip: p(RX.D - 26, PLAT_Y[7] + 14),
    state: "NORMAL",
  }

  // ═══════════════════════════════════════════════════════════════
  //  POINTS — Upper yard
  // ═══════════════════════════════════════════════════════════════
  points["UY_IN"] = {
    id: "UY_IN", at: p(UY_ENTRY_X, UP_MAIN_Y),
    normalTip:  p(UY_ENTRY_X - 32, UP_MAIN_Y),
    reverseTip: p(UY_ENTRY_X - 26, UP_MAIN_Y - 14),
    state: "NORMAL",
  }
  points["UY_P1"] = {
    id: "UY_P1", at: p(UYX.LADDER_X1, UY.LEAD_IN),
    normalTip:  p(UYX.LADDER_X1 - 32, UY.LEAD_IN),
    reverseTip: p(UYX.LADDER_X1 - 26, UY.LEAD_IN - 14),
    state: "NORMAL",
  }
  points["UY_P2"] = {
    id: "UY_P2", at: p(UYX.LADDER_X2, UY.LEAD_IN),
    normalTip:  p(UYX.LADDER_X2 - 32, UY.LEAD_IN),
    reverseTip: p(UYX.LADDER_X2 - 26, UY.LEAD_IN - 14),
    state: "NORMAL",
  }
  points["UY_P3"] = {
    id: "UY_P3", at: p(UYX.LADDER_X3, UY.LEAD_IN),
    normalTip:  p(UYX.LADDER_X3 - 32, UY.LEAD_IN),
    reverseTip: p(UYX.LADDER_X3 - 26, UY.LEAD_IN - 14),
    state: "NORMAL",
  }

  // ═══════════════════════════════════════════════════════════════
  //  POINTS — Lower yard (ladder off DN main)
  // ═══════════════════════════════════════════════════════════════
  points["LY_IN"] = {
    id: "LY_IN", at: p(LY_ENTRY_X, DN_MAIN_Y),
    normalTip:  p(LY_ENTRY_X - 32, DN_MAIN_Y),
    reverseTip: p(LY_ENTRY_X - 26, DN_MAIN_Y + 14),
    state: "NORMAL",
  }
  points["LY_P1"] = {
    id: "LY_P1", at: p(LYX.LADDER_L1, LY.LEAD_IN),
    normalTip:  p(LYX.LADDER_L1 - 32, LY.LEAD_IN),
    reverseTip: p(LYX.LADDER_L1 - 26, LY.LEAD_IN + 14),
    state: "NORMAL",
  }
  points["LY_P2"] = {
    id: "LY_P2", at: p(LYX.LADDER_L2, LY.LEAD_IN),
    normalTip:  p(LYX.LADDER_L2 - 32, LY.LEAD_IN),
    reverseTip: p(LYX.LADDER_L2 - 26, LY.LEAD_IN + 14),
    state: "NORMAL",
  }
  points["LY_P3"] = {
    id: "LY_P3", at: p(LYX.LADDER_L3, LY.LEAD_IN),
    normalTip:  p(LYX.LADDER_L3 - 32, LY.LEAD_IN),
    reverseTip: p(LYX.LADDER_L3 - 26, LY.LEAD_IN + 14),
    state: "NORMAL",
  }
  points["LY_P4"] = {
    id: "LY_P4", at: p(LYX.LADDER_L4, LY.LEAD_IN),
    normalTip:  p(LYX.LADDER_L4 - 32, LY.LEAD_IN),
    reverseTip: p(LYX.LADDER_L4 - 26, LY.LEAD_IN + 14),
    state: "NORMAL",
  }
  points["LY_P5"] = {
    id: "LY_P5", at: p(LYX.LADDER_L5, LY.LEAD_IN),
    normalTip:  p(LYX.LADDER_L5 - 32, LY.LEAD_IN),
    reverseTip: p(LYX.LADDER_L5 - 26, LY.LEAD_IN + 14),
    state: "NORMAL",
  }
  points["LY_P6"] = {
    id: "LY_P6", at: p(LYX.LADDER_L6, LY.LEAD_IN),
    normalTip:  p(LYX.LADDER_L6 - 32, LY.LEAD_IN),
    reverseTip: p(LYX.LADDER_L6 - 26, LY.LEAD_IN + 14),
    state: "NORMAL",
  }
  points["LY_P7"] = {
    id: "LY_P7", at: p(LYX.LADDER_L7, LY.LEAD_IN),
    normalTip:  p(LYX.LADDER_L7 - 32, LY.LEAD_IN),
    reverseTip: p(LYX.LADDER_L7 - 26, LY.LEAD_IN + 14),
    state: "NORMAL",
  }
  points["LY_P8"] = {
    id: "LY_P8", at: p(LYX.LADDER_L8, LY.LEAD_IN),
    normalTip:  p(LYX.LADDER_L8 - 32, LY.LEAD_IN),
    reverseTip: p(LYX.LADDER_L8 - 26, LY.LEAD_IN + 14),
    state: "NORMAL",
  }

  // ═══════════════════════════════════════════════════════════════
  //  SIGNALS
  // ═══════════════════════════════════════════════════════════════
  const addSig = (id: string, at: Pt, dir: "UP"|"DOWN", kind: SignalDef["kind"], angle: number) => {
    signals[id] = { id, at, dir, kind, facingAngle: angle }
  }
  // West approach (UP entry signals):
  addSig("DL_UP", p(180, UP_MAIN_Y - 36), "UP",   "distant", 0)
  addSig("HL_UP", p(380, UP_MAIN_Y - 36), "UP",   "home",    0)
  // East approach (DN entry signals):
  addSig("DL_DN", p(4620, DN_MAIN_Y + 36), "DOWN", "distant", Math.PI)
  addSig("HL_DN", p(4420, DN_MAIN_Y + 36), "DOWN", "home",    Math.PI)
  // Platform starters (left end = DN starters, right end = UP starters)
  for (let i = 1; i <= 8; i++) {
    addSig(`P${i}_IN`,  p(PLAT_X_START - 42, PLAT_Y[i] - 28), "UP",   "starter", 0)
    addSig(`P${i}_OUT`, p(PLAT_X_END   + 42, PLAT_Y[i] - 28), "UP",   "starter", 0)
  }
  // Exit signals:
  addSig("XR_UP", p(4200, UP_MAIN_Y - 36), "UP",   "home", 0)
  addSig("XR_DN", p(600,  DN_MAIN_Y + 36), "DOWN", "home", Math.PI)

  // ═══════════════════════════════════════════════════════════════
  //  PLATFORMS
  // ═══════════════════════════════════════════════════════════════
  const PLAT_LEN_M = [0, 240, 250, 300, 360, 360, 300, 250, 240]
  const PLAT_IS_MAIN = [false, false, false, false, true, true, false, false, false]
  const platforms: PlatformDef[] = []
  for (let i = 1; i <= 8; i++) {
    platforms.push({
      id: `P${i}`,
      index: i,
      blockId: `PLAT_${i}`,
      y: PLAT_Y[i],
      xStart: PLAT_X_START,
      xEnd: PLAT_X_END,
      lengthM: PLAT_LEN_M[i],
      isMain: PLAT_IS_MAIN[i],
    })
  }

  // ═══════════════════════════════════════════════════════════════
  //  YARD SIDINGS (for UI display)
  // ═══════════════════════════════════════════════════════════════
  const yardSidings: YardSidingDef[] = [
    { id: "UY1", label: "Loco Stable 1", blockId: "UY_S1", section: "upper_yard", y: UY.S1, xStart: UYX.LADDER_X1, xEnd: UYX.END, purpose: "loco_stable" },
    { id: "UY2", label: "Loco Stable 2", blockId: "UY_S2", section: "upper_yard", y: UY.S2, xStart: UYX.LADDER_X2, xEnd: UYX.END, purpose: "loco_stable" },
    { id: "UY3", label: "Loco Stable 3", blockId: "UY_S3", section: "upper_yard", y: UY.S3, xStart: UYX.LADDER_X3, xEnd: UYX.END, purpose: "loco_stable" },
    { id: "UY4", label: "Holding Line", blockId: "UY_S4", section: "upper_yard", y: UY.S4, xStart: UYX.LADDER_X4, xEnd: UYX.END, purpose: "holding" },
    { id: "LY1", label: "Carriage Stable 1", blockId: "LY_S1", section: "lower_yard", y: LY.S1, xStart: LYX.LADDER_L1, xEnd: LY_END_X, purpose: "carriage_stable" },
    { id: "LY2", label: "Carriage Stable 2", blockId: "LY_S2", section: "lower_yard", y: LY.S2, xStart: LYX.LADDER_L2, xEnd: LY_END_X, purpose: "carriage_stable" },
    { id: "LY3", label: "Carriage Stable 3", blockId: "LY_S3", section: "lower_yard", y: LY.S3, xStart: LYX.LADDER_L3, xEnd: LY_END_X, purpose: "carriage_stable" },
    { id: "LY4", label: "Maintenance 1",     blockId: "LY_S4", section: "lower_yard", y: LY.S4, xStart: LYX.LADDER_L4, xEnd: LY_END_X, purpose: "maintenance" },
    { id: "LY5", label: "Maintenance 2",     blockId: "LY_S5", section: "lower_yard", y: LY.S5, xStart: LYX.LADDER_L5, xEnd: LY_END_X, purpose: "maintenance" },
    { id: "LY6", label: "Loco Holding",      blockId: "LY_S6", section: "lower_yard", y: LY.S6, xStart: LYX.LADDER_L6, xEnd: LY_END_X, purpose: "loco_stable" },
    { id: "LY7", label: "Loco Holding 2",    blockId: "LY_S7", section: "lower_yard", y: LY.S7, xStart: LYX.LADDER_L7, xEnd: LY_END_X, purpose: "loco_stable" },
    { id: "LY8", label: "Reception Line",    blockId: "LY_S8", section: "lower_yard", y: LY.S8, xStart: LYX.LADDER_L8, xEnd: LY_END_X, purpose: "holding" },
    { id: "LYG1", label: "Goods Line 1",    blockId: "LY_G1", section: "lower_yard", y: LY.GOODS1, xStart: LYX.LADDER_L4, xEnd: LY_END_X, purpose: "goods" },
    { id: "LYG2", label: "Goods Line 2",    blockId: "LY_G2", section: "lower_yard", y: LY.GOODS2, xStart: LYX.LADDER_L4, xEnd: LY_END_X, purpose: "goods" },
  ]

  // ═══════════════════════════════════════════════════════════════
  //  ROUTES — builder helpers
  // ═══════════════════════════════════════════════════════════════
  const routes: Record<string, RouteDef> = {}

  function buildRoutePoly(chain: string[]) {
    const oriented = orientChain(chain, blocks)
    const ranges: { blockId: string; start: number; end: number }[] = []
    let s = 0
    const pts: Pt[] = []
    for (const step of oriented) {
      const seg = blocks[step.blockId]?.poly
      if (!seg) continue
      const start = s
      for (let i = 0; i < seg.pts.length - 1; i++) {
        const a = seg.pts[step.rev ? seg.pts.length - 1 - i : i]
        const b = seg.pts[step.rev ? seg.pts.length - 2 - i : i + 1]
        const last = pts[pts.length - 1]
        if (!last || Math.abs(last.x - a.x) > 0.01 || Math.abs(last.y - a.y) > 0.01) {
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

  // ── UP ARRIVALS (west→east, trains enter from west) ──────────────
  function upArrival(k: number): { blocks: string[]; points: RouteDef["points"] } {
    switch (k) {
      case 1: return {
        blocks: ["AL_UP1","AL_UP2","U_TH_A","U_MID_AB","U_TH_B","U_MID_BC","U_TH_C","U_L_P1","PLAT_1"],
        points: [{id:"PU_A",state:"REVERSE"},{id:"PU_B",state:"REVERSE"},{id:"PU_C",state:"REVERSE"}],
      }
      case 2: return {
        blocks: ["AL_UP1","AL_UP2","U_TH_A","U_MID_AB","U_TH_B","U_MID_BC","U_TH_C","U_L_P2","PLAT_2"],
        points: [{id:"PU_A",state:"REVERSE"},{id:"PU_B",state:"REVERSE"},{id:"PU_C",state:"NORMAL"}],
      }
      case 3: return {
        blocks: ["AL_UP1","AL_UP2","U_TH_A","U_MID_AB","U_TH_B","U_L_P3","PLAT_3"],
        points: [{id:"PU_A",state:"REVERSE"},{id:"PU_B",state:"NORMAL"}],
      }
      case 4: return {
        blocks: ["AL_UP1","AL_UP2","U_TH_A","U_TH_D","U_L_P4","PLAT_4"],
        points: [{id:"PU_A",state:"NORMAL"},{id:"PU_X",state:"NORMAL"}],
      }
      case 5: return {
        blocks: ["AL_UP1","AL_UP2","U_TH_A","U_TH_D","XOVER_U2D","D_TH_D","D_L_P5","PLAT_5"],
        points: [{id:"PU_A",state:"NORMAL"},{id:"PU_X",state:"REVERSE"},{id:"PD_X",state:"REVERSE"}],
      }
      case 6: return {
        blocks: ["AL_UP1","AL_UP2","U_TH_A","U_TH_D","XOVER_U2D","D_TH_D","D_MID_AB","D_L_P6","PLAT_6"],
        points: [{id:"PU_A",state:"NORMAL"},{id:"PU_X",state:"REVERSE"},{id:"PD_X",state:"REVERSE"},{id:"PD_A",state:"REVERSE"},{id:"PD_B",state:"NORMAL"}],
      }
      case 7: return {
        blocks: ["AL_UP1","AL_UP2","U_TH_A","U_TH_D","XOVER_U2D","D_TH_D","D_MID_AB","D_TH_B","D_L_P7","PLAT_7"],
        points: [{id:"PU_A",state:"NORMAL"},{id:"PU_X",state:"REVERSE"},{id:"PD_X",state:"REVERSE"},{id:"PD_A",state:"REVERSE"},{id:"PD_B",state:"REVERSE"},{id:"PD_C",state:"NORMAL"}],
      }
      default: return { // case 8
        blocks: ["AL_UP1","AL_UP2","U_TH_A","U_TH_D","XOVER_U2D","D_TH_D","D_MID_AB","D_TH_B","D_MID_BC","D_L_P8","PLAT_8"],
        points: [{id:"PU_A",state:"NORMAL"},{id:"PU_X",state:"REVERSE"},{id:"PD_X",state:"REVERSE"},{id:"PD_A",state:"REVERSE"},{id:"PD_B",state:"REVERSE"},{id:"PD_C",state:"REVERSE"}],
      }
    }
  }

  // ── UP DEPARTURES (platform→east exit) ──────────────────────────
  function upDeparture(k: number): { blocks: string[]; points: RouteDef["points"] } {
    switch (k) {
      case 1: return {
        blocks: ["PLAT_1","R_U_L_P1","R_U_TH_X","R_U_TH_B","R_U_MID_BA","AR_UP1","AR_UP2"],
        points: [{id:"RU_D",state:"REVERSE"},{id:"RU_B",state:"REVERSE"},{id:"RU_A",state:"REVERSE"}],
      }
      case 2: return {
        blocks: ["PLAT_2","R_U_L_P2","R_U_TH_B","R_U_MID_BA","AR_UP1","AR_UP2"],
        points: [{id:"RU_B",state:"NORMAL"},{id:"RU_A",state:"REVERSE"}],
      }
      case 3: return {
        blocks: ["PLAT_3","R_U_L_P3","R_U_TH_C","R_U_MID_CB","R_U_TH_B","R_U_MID_BA","AR_UP1","AR_UP2"],
        points: [{id:"RU_C",state:"NORMAL"},{id:"RU_B",state:"NORMAL"},{id:"RU_A",state:"REVERSE"}],
      }
      case 4: return {
        blocks: ["PLAT_4","R_U_L_P4","R_U_TH_D","AR_UP1","AR_UP2"],
        points: [{id:"RU_X",state:"NORMAL"},{id:"RU_A",state:"NORMAL"}],
      }
      case 5: return {
        blocks: ["PLAT_5","R_D_L_P5","R_D_TH_D","R_XOVER_D2U","R_U_TH_D","AR_UP1","AR_UP2"],
        points: [{id:"RD_X",state:"REVERSE"},{id:"RU_X",state:"REVERSE"},{id:"RU_A",state:"NORMAL"}],
      }
      case 6: return {
        blocks: ["PLAT_6","R_D_L_P6","R_D_TH_C","R_D_MID_CB","R_D_TH_D","R_XOVER_D2U","R_U_TH_D","AR_UP1","AR_UP2"],
        points: [{id:"RD_C",state:"NORMAL"},{id:"RD_A",state:"NORMAL"},{id:"RD_X",state:"REVERSE"},{id:"RU_X",state:"REVERSE"},{id:"RU_A",state:"NORMAL"}],
      }
      case 7: return {
        blocks: ["PLAT_7","R_D_L_P7","R_D_TH_B","R_D_MID_CB","R_D_TH_D","R_XOVER_D2U","R_U_TH_D","AR_UP1","AR_UP2"],
        points: [{id:"RD_B",state:"NORMAL"},{id:"RD_A",state:"NORMAL"},{id:"RD_X",state:"REVERSE"},{id:"RU_X",state:"REVERSE"},{id:"RU_A",state:"NORMAL"}],
      }
      default: return { // case 8
        blocks: ["PLAT_8","R_D_L_P8","R_D_TH_X","R_D_TH_B","R_D_MID_CB","R_D_TH_D","R_XOVER_D2U","R_U_TH_D","AR_UP1","AR_UP2"],
        points: [{id:"RD_D",state:"REVERSE"},{id:"RD_B",state:"REVERSE"},{id:"RD_A",state:"NORMAL"},{id:"RD_X",state:"REVERSE"},{id:"RU_X",state:"REVERSE"},{id:"RU_A",state:"NORMAL"}],
      }
    }
  }

  // ── DN ARRIVALS (east→west, trains enter from east) ──────────────
  function dnArrival(k: number): { blocks: string[]; points: RouteDef["points"] } {
    switch (k) {
      case 8: return {
        blocks: ["AR_DN2","AR_DN1","R_D_TH_A","R_D_MID_BA","R_D_TH_B","R_D_TH_X","R_D_L_P8","PLAT_8"],
        points: [{id:"RD_A",state:"REVERSE"},{id:"RD_B",state:"REVERSE"},{id:"RD_D",state:"REVERSE"}],
      }
      case 7: return {
        blocks: ["AR_DN2","AR_DN1","R_D_TH_A","R_D_MID_BA","R_D_TH_B","R_D_L_P7","PLAT_7"],
        points: [{id:"RD_A",state:"REVERSE"},{id:"RD_B",state:"NORMAL"}],
      }
      case 6: return {
        blocks: ["AR_DN2","AR_DN1","R_D_TH_A","R_D_MID_BA","R_D_TH_C","R_D_L_P6","PLAT_6"],
        points: [{id:"RD_A",state:"REVERSE"},{id:"RD_C",state:"NORMAL"}],
      }
      case 5: return {
        blocks: ["AR_DN2","AR_DN1","R_D_TH_A","R_D_TH_D","R_D_L_P5","PLAT_5"],
        points: [{id:"RD_A",state:"NORMAL"},{id:"RD_X",state:"NORMAL"}],
      }
      case 4: return {
        blocks: ["AR_DN2","AR_DN1","R_D_TH_A","R_D_TH_D","R_XOVER_D2U","R_U_TH_D","R_U_L_P4","PLAT_4"],
        points: [{id:"RD_A",state:"NORMAL"},{id:"RD_X",state:"REVERSE"},{id:"RU_X",state:"REVERSE"}],
      }
      case 3: return {
        blocks: ["AR_DN2","AR_DN1","R_D_TH_A","R_D_TH_D","R_XOVER_D2U","R_U_TH_D","R_U_TH_C","R_U_L_P3","PLAT_3"],
        points: [{id:"RD_A",state:"NORMAL"},{id:"RD_X",state:"REVERSE"},{id:"RU_X",state:"REVERSE"},{id:"RU_C",state:"NORMAL"}],
      }
      case 2: return {
        blocks: ["AR_DN2","AR_DN1","R_D_TH_A","R_D_TH_D","R_XOVER_D2U","R_U_TH_D","R_U_TH_B","R_U_L_P2","PLAT_2"],
        points: [{id:"RD_A",state:"NORMAL"},{id:"RD_X",state:"REVERSE"},{id:"RU_X",state:"REVERSE"},{id:"RU_B",state:"NORMAL"}],
      }
      default: return { // case 1
        blocks: ["AR_DN2","AR_DN1","R_D_TH_A","R_D_TH_D","R_XOVER_D2U","R_U_TH_D","R_U_TH_A","R_U_TH_X","R_U_L_P1","PLAT_1"],
        points: [{id:"RD_A",state:"NORMAL"},{id:"RD_X",state:"REVERSE"},{id:"RU_X",state:"REVERSE"},{id:"RU_B",state:"REVERSE"},{id:"RU_D",state:"REVERSE"}],
      }
    }
  }

  // ── DN DEPARTURES (platform→west exit) ──────────────────────────
  function dnDeparture(k: number): { blocks: string[]; points: RouteDef["points"] } {
    switch (k) {
      case 5: return {
        blocks: ["PLAT_5","D_L_P5","D_TH_D","D_TH_A","AL_DN2","AL_DN1"],
        points: [{id:"PD_X",state:"NORMAL"},{id:"PD_A",state:"NORMAL"}],
      }
      case 6: return {
        blocks: ["PLAT_6","D_L_P6","D_MID_AB","D_TH_A","AL_DN2","AL_DN1"],
        points: [{id:"PD_B",state:"NORMAL"},{id:"PD_A",state:"REVERSE"}],
      }
      case 7: return {
        blocks: ["PLAT_7","D_L_P7","D_TH_B","D_MID_AB","D_TH_A","AL_DN2","AL_DN1"],
        points: [{id:"PD_C",state:"NORMAL"},{id:"PD_B",state:"REVERSE"},{id:"PD_A",state:"REVERSE"}],
      }
      case 8: return {
        blocks: ["PLAT_8","D_L_P8","D_MID_BC","D_TH_B","D_MID_AB","D_TH_A","AL_DN2","AL_DN1"],
        points: [{id:"PD_C",state:"REVERSE"},{id:"PD_B",state:"REVERSE"},{id:"PD_A",state:"REVERSE"}],
      }
      case 4: return {
        blocks: ["PLAT_4","U_L_P4","U_TH_D","XOVER_D2U","D_TH_D","D_TH_A","AL_DN2","AL_DN1"],
        points: [{id:"PU_X",state:"REVERSE"},{id:"PD_X",state:"REVERSE"},{id:"PD_A",state:"NORMAL"}],
      }
      case 3: return {
        blocks: ["PLAT_3","U_L_P3","U_TH_B","U_MID_AB","U_TH_A","XOVER_D2U","D_TH_D","D_TH_A","AL_DN2","AL_DN1"],
        points: [{id:"PU_B",state:"NORMAL"},{id:"PU_A",state:"REVERSE"},{id:"PU_X",state:"REVERSE"},{id:"PD_X",state:"REVERSE"},{id:"PD_A",state:"NORMAL"}],
      }
      case 2: return {
        blocks: ["PLAT_2","U_L_P2","U_TH_C","U_MID_BC","U_TH_B","U_MID_AB","U_TH_A","XOVER_D2U","D_TH_D","D_TH_A","AL_DN2","AL_DN1"],
        points: [{id:"PU_C",state:"NORMAL"},{id:"PU_B",state:"REVERSE"},{id:"PU_A",state:"REVERSE"},{id:"PU_X",state:"REVERSE"},{id:"PD_X",state:"REVERSE"},{id:"PD_A",state:"NORMAL"}],
      }
      default: return { // case 1
        blocks: ["PLAT_1","U_L_P1","U_TH_X","U_TH_C","U_MID_BC","U_TH_B","U_MID_AB","U_TH_A","XOVER_D2U","D_TH_D","D_TH_A","AL_DN2","AL_DN1"],
        points: [{id:"PU_C",state:"REVERSE"},{id:"PU_B",state:"REVERSE"},{id:"PU_A",state:"REVERSE"},{id:"PU_X",state:"REVERSE"},{id:"PD_X",state:"REVERSE"},{id:"PD_A",state:"NORMAL"}],
      }
    }
  }

  // Build UP arrivals
  for (let k = 1; k <= 8; k++) {
    const { blocks: b, points: pts } = upArrival(k)
    const built = buildRoutePoly(b)
    const pr = built.ranges.find((r) => r.blockId === `PLAT_${k}`)!
    routes[`ARR_U_P${k}`] = {
      id: `ARR_U_P${k}`, kind: "ARR", platform: k,
      from: "HL_UP", to: `P${k}_OUT`, dir: "UP",
      blocks: b, points: pts, poly: built.poly, ranges: built.ranges,
      stopS: pr ? pr.start + (pr.end - pr.start) * 0.62 : undefined,
    }
  }

  // Build UP departures
  for (let k = 1; k <= 8; k++) {
    const { blocks: b, points: pts } = upDeparture(k)
    const built = buildRoutePoly(b)
    routes[`DEP_U_P${k}`] = {
      id: `DEP_U_P${k}`, kind: "DEP", platform: k,
      from: `P${k}_OUT`, to: "XR_UP", dir: "UP",
      blocks: b, points: pts, poly: built.poly, ranges: built.ranges,
    }
  }

  // Build DN arrivals
  for (let k = 1; k <= 8; k++) {
    const { blocks: b, points: pts } = dnArrival(k)
    const built = buildRoutePoly(b)
    const pr = built.ranges.find((r) => r.blockId === `PLAT_${k}`)!
    routes[`ARR_D_P${k}`] = {
      id: `ARR_D_P${k}`, kind: "ARR", platform: k,
      from: "HL_DN", to: `P${k}_IN`, dir: "DOWN",
      blocks: b, points: pts, poly: built.poly, ranges: built.ranges,
      stopS: pr ? pr.start + (pr.end - pr.start) * 0.38 : undefined,
    }
  }

  // Build DN departures
  for (let k = 1; k <= 8; k++) {
    const { blocks: b, points: pts } = dnDeparture(k)
    const built = buildRoutePoly(b)
    routes[`DEP_D_P${k}`] = {
      id: `DEP_D_P${k}`, kind: "DEP", platform: k,
      from: `P${k}_IN`, to: "XR_DN", dir: "DOWN",
      blocks: b, points: pts, poly: built.poly, ranges: built.ranges,
    }
  }

  // THRU routes
  {
    const b = ["AL_UP1","AL_UP2","U_TH_A","U_TH_D","THRU_UP","R_U_TH_D","AR_UP1","AR_UP2"]
    const built = buildRoutePoly(b)
    routes["THRU_UP"] = {
      id: "THRU_UP", kind: "THRU", platform: 0,
      from: "HL_UP", to: "XR_UP", dir: "UP",
      blocks: b, points: [{id:"PU_A",state:"NORMAL"},{id:"PU_X",state:"NORMAL"},{id:"RU_X",state:"NORMAL"},{id:"RU_A",state:"NORMAL"}],
      poly: built.poly, ranges: built.ranges, through: true,
    }
  }
  {
    const b = ["AR_DN2","AR_DN1","R_D_TH_A","R_D_TH_D","THRU_DN","D_TH_D","D_TH_A","AL_DN2","AL_DN1"]
    const built = buildRoutePoly(b)
    routes["THRU_DN"] = {
      id: "THRU_DN", kind: "THRU", platform: 0,
      from: "HL_DN", to: "XR_DN", dir: "DOWN",
      blocks: b, points: [{id:"RD_A",state:"NORMAL"},{id:"RD_X",state:"NORMAL"},{id:"PD_X",state:"NORMAL"},{id:"PD_A",state:"NORMAL"}],
      poly: built.poly, ranges: built.ranges, through: true,
    }
  }

  // Finalise block lengths
  for (const id in blocks) blocks[id].length = blocks[id].poly.length

  return {
    width: W,
    height: H,
    upMainY: UP_MAIN_Y,
    dnMainY: DN_MAIN_Y,
    blocks,
    points,
    signals,
    platforms,
    yardSidings,
    routes,
  }
}
