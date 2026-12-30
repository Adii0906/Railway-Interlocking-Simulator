"use client"

import { useEffect, useState } from "react"
import { Maximize, Minus, Plus, X } from "lucide-react"
import { routeIdFor, useSimulation, type Simulation } from "@/hooks/use-simulation"
import { CommandBar } from "./components/command-bar"
import { DispatcherPanel } from "./components/dispatcher-panel"
import { TrainPanel } from "./components/train-panel"
import { EventLog, StatusPanel } from "./components/status-panels"
import { FirstSteps, Intro, Legend } from "./components/guide"
import { Btn } from "./components/panel"

export default function Page() {
  const sim = useSimulation()
  const { engine, attachCanvas, setSelection, zoomBy, fitView } = sim
  const [guide, setGuide] = useState(true)
  const reset = () => {
    engine.reset()
    sim.audio.stop()
    setSelection({ entry: null, destination: null, point: null, train: null })
  }

  return (
    <main className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      <CommandBar sim={sim} onReset={reset} guideOpen={guide} onGuide={() => setGuide(!guide)} />
      <Instruction sim={sim} />

      <section aria-label="Station diagram" className="relative h-[46dvh] shrink-0 lg:h-auto lg:min-h-0 lg:flex-1">
        <canvas ref={attachCanvas} className="absolute inset-0 size-full touch-none"
          aria-label="Track diagram of the station. Everything on it can also be read and operated from the panels below." role="img" />
        {guide && <Intro onClose={() => setGuide(false)} className="absolute top-2 left-2 hidden w-[27%] lg:block" />}
        {guide && <FirstSteps className="absolute top-2 right-2 hidden w-[27%] lg:block" />}
        {guide && <Legend className="absolute bottom-2 left-2 hidden lg:grid" />}
        <div className="absolute right-2 bottom-2 flex gap-1">
          <Btn aria-label="Zoom out" onClick={() => zoomBy(1 / 1.25)}><Minus className="size-3.5" /></Btn>
          <Btn aria-label="Zoom in" onClick={() => zoomBy(1.25)}><Plus className="size-3.5" /></Btn>
          <Btn aria-label="Fit whole station" onClick={fitView}><Maximize className="size-3.5" /></Btn>
        </div>
      </section>

      {guide && (
        <div className="lg:hidden">
          <Intro onClose={() => setGuide(false)} className="border-x-0" />
          <FirstSteps className="border-x-0 border-t-0" />
          <Legend className="border-x-0 border-t-0" />
        </div>
      )}

      <div className="grid gap-px border-t bg-border md:grid-cols-2 lg:h-[clamp(230px,35dvh,400px)] lg:shrink-0 lg:grid-cols-[1.05fr_1.1fr_1.15fr_1.2fr]">
        <DispatcherPanel sim={sim} />
        <TrainPanel sim={sim} />
        <StatusPanel sim={sim} />
        <EventLog sim={sim} />
      </div>
    </main>
  )
}

/** Says what the interlocking just decided, or what the operator can do next. */
function Instruction({ sim }: { sim: Simulation }) {
  const { engine, selection } = sim
  const [dismissed, setDismissed] = useState(0)
  const d = engine.decision
  const okSeq = d?.ok ? d.seq : 0
  useEffect(() => {
    if (!okSeq) return
    const timer = setTimeout(() => setDismissed(okSeq), 8000)
    return () => clearTimeout(timer)
  }, [okSeq])
  const showDecision = d && d.seq !== dismissed && !selection.entry
  const refusal = d && d.seq !== dismissed && !d.ok && d.route === routeIdFor(selection)

  if (d && (showDecision || refusal)) {
    return (
      <div role="alert" className={`flex min-h-9 items-center gap-3 border-b px-4 py-1.5 text-[13px] ${d.ok ? "bg-card" : "bg-blocked text-[#1d0d02]"}`}>
        <p className="min-w-0 flex-1"><b>{d.title}.</b> {d.lines.join(" ")}{d.ok && engine.paused && " The simulation is paused, so nothing moves until you start it."}</p>
        <button type="button" aria-label="Dismiss message" className="p-1" onClick={() => setDismissed(d.seq)}><X className="size-4" /></button>
      </div>
    )
  }
  const text = selection.destination ? "Check the highlighted route, then press Request route."
    : selection.entry ? `${selection.entry} selected. Now click a destination: a road, or the exit signal. Blue labels are available.`
      : !engine.started ? "Press Start to run the simulation, then click a signal to begin setting a route."
        : "Click a signal to begin setting a route. Click a train or a point to control it."
  return <div className="flex min-h-9 items-center border-b bg-card px-4 py-1.5 text-[13px] text-muted-foreground">{text}</div>
}
