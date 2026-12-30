"use client"

import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import { Engine } from "@/lib/sim/engine"
import { CanvasRenderer, type DiagramView, type Pick } from "@/lib/render/renderer"
import { AudioManager } from "@/lib/audio/audio-manager"

/** What the operator has picked. The railway's own state lives only in the engine. */
export interface OperatorSelection {
  entry: string | null
  destination: string | null
  point: string | null
  train: string | null
}

const EMPTY: OperatorSelection = { entry: null, destination: null, point: null, train: null }
const PANEL_REFRESH_MS = 120
const BLAME_MS = 5000

export function routeIdFor(sel: OperatorSelection): string | null {
  return sel.entry && sel.destination ? `${sel.entry}-${sel.destination}` : null
}

/** Pick a signal, then a destination: the entry–exit method used on route-setting panels. */
export function applyPick(engine: Engine, sel: OperatorSelection, pick: Pick | null): OperatorSelection {
  if (!pick) return EMPTY
  if (pick.kind === "train") return { ...EMPTY, train: pick.id }
  if (pick.kind === "point") return { ...sel, point: pick.id, train: null }
  if (sel.entry) {
    const route = Object.values(engine.layout.routes)
      .find((r) => r.entry === sel.entry && (r.destination === pick.id || r.exit === pick.id))
    if (route) return { ...EMPTY, entry: sel.entry, destination: route.destination }
  }
  if (pick.kind === "signal") {
    const isEntry = Object.values(engine.layout.routes).some((r) => r.entry === pick.id)
    return isEntry ? { ...EMPTY, entry: pick.id } : sel
  }
  return sel
}

export function useSimulation() {
  const [engine] = useState(() => new Engine())
  const [audio] = useState(() => new AudioManager())
  const [selection, setSelection] = useState<OperatorSelection>(EMPTY)
  const [, refresh] = useReducer((n: number) => n + 1, 0)
  const rendererRef = useRef<CanvasRenderer | null>(null)
  const selectionRef = useRef(selection)
  selectionRef.current = selection

  const attachCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
    rendererRef.current?.dispose()
    rendererRef.current = canvas
      ? new CanvasRenderer(canvas, engine, (pick) => setSelection((sel) => applyPick(engine, sel, pick)))
      : null
  }, [engine])

  useEffect(() => {
    let frame = 0
    let last = performance.now()
    let lastPanels = 0
    let decision = { seq: 0, at: 0 }

    const loop = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      engine.update(dt)
      for (const loco of engine.hornQueue.splice(0)) audio.playHorn(loco)
      const latest = engine.decision
      if (latest && latest.seq !== decision.seq) decision = { seq: latest.seq, at: now }
      const showBlame = latest && !latest.ok && now - decision.at < BLAME_MS
      rendererRef.current?.render(diagramView(engine, selectionRef.current, showBlame ? latest : null), dt)
      if (now - lastPanels > PANEL_REFRESH_MS) {
        lastPanels = now
        refresh()
      }
      frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [engine, audio])

  /** Run an operator command and show its effect at once. */
  const act = useCallback((command: () => void) => {
    audio.unlock()
    command()
    refresh()
  }, [audio])

  return {
    engine, audio, selection, setSelection, attachCanvas, act,
    zoomBy: (f: number) => rendererRef.current?.zoomBy(f),
    fitView: () => rendererRef.current?.fitView(),
  }
}

export type Simulation = ReturnType<typeof useSimulation>

function diagramView(engine: Engine, sel: OperatorSelection, blamed: DiagramView["blamed"]): DiagramView {
  const id = routeIdFor(sel)
  const route = id ? engine.layout.routes[id] ?? null : null
  const already = id !== null && engine.interlocking.active.has(id)
  const options = new Map<string, boolean>()
  if (sel.entry && !already) {
    for (const r of Object.values(engine.layout.routes)) {
      if (r.entry === sel.entry) options.set(r.destination, engine.interlocking.check(r.id).ok)
    }
  }
  return {
    entry: sel.entry, route: already ? null : route, check: route && !already ? engine.interlocking.check(route.id) : null,
    options, point: sel.point, train: sel.train, blamed,
  }
}
