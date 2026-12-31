"use client"

import { CircleHelp, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react"
import type { Simulation } from "@/hooks/use-simulation"
import { Btn } from "./panel"
import { SocialButtons } from "./social-buttons"

const SPEEDS = [1, 2, 4, 8, 16]

export function CommandBar({ sim, onReset, guideOpen, onGuide }: {
  sim: Simulation
  onReset: () => void
  guideOpen: boolean
  onGuide: () => void
}) {
  const { engine, audio, act } = sim
  const status = !engine.started ? "Ready to start" : engine.paused ? "Paused" : "Running"
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-card px-4 py-2">
      <div>
        <h1 className="text-[15px] font-semibold">Railway Interlocking Simulator</h1>
        <p className="text-xs text-muted-foreground">A simulation to understand how a railway interlocking system works</p>
      </div>

      <div className="flex items-center gap-2" role="status">
        <span className={`size-2 rounded-full ${status === "Running" ? "bg-clear" : "bg-route"}`} />
        <span className="w-24 text-xs">{status}</span>
        <span className="font-mono text-sm tabular-nums">{engine.clock()}</span>
      </div>

      <div className="flex items-center gap-1.5">
        <Btn variant={engine.paused ? "primary" : "plain"} className="w-24"
          onClick={() => act(() => { if (engine.paused) engine.start(); else engine.paused = true })}>
          {engine.paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
          {!engine.started ? "Start" : engine.paused ? "Resume" : "Pause"}
        </Btn>
        <Btn onClick={() => act(onReset)}><RotateCcw className="size-3.5" />Reset</Btn>
      </div>

      <div className="flex items-center gap-1" role="group" aria-label="Simulation speed">
        <span className="mr-1 text-xs text-muted-foreground lg:max-[1439px]:hidden">Speed</span>
        {SPEEDS.map((s) => (
          <Btn key={s} active={engine.speedMul === s} className="px-2" onClick={() => act(() => { engine.speedMul = s })}>{s}×</Btn>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 lg:ml-auto">
        <Btn active={engine.autoRouting} title="Sets routes for booked trains, through the same interlocking checks"
          onClick={() => act(() => {
            engine.autoRouting = !engine.autoRouting
            engine.addLog(`Automatic route setting ${engine.autoRouting ? "on" : "off"}.`)
          })}>
          Auto routes: {engine.autoRouting ? "on" : "off"}
        </Btn>
        <Btn aria-label={audio.muted ? "Turn horn on" : "Turn horn off"} onClick={() => act(() => { audio.setMuted(!audio.muted) })}>
          {audio.muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
        </Btn>
        <Btn active={guideOpen} onClick={onGuide}><CircleHelp className="size-3.5" />Guide</Btn>
        <SocialButtons />
      </div>
    </header>
  )
}
