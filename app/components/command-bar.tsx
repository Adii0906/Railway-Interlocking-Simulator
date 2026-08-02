"use client"

import { Pause, Play, Moon, Sun, RotateCcw, Zap, Cpu, Gauge, TrainFront, Volume2, VolumeX } from "lucide-react"
import { CtrlButton } from "./panel"
import type { SimSnapshot } from "@/hooks/use-simulation"

const SPEEDS = [1, 2, 4, 8]

export function CommandBar({
  snap,
  actions,
}: {
  snap: SimSnapshot
  actions: {
    togglePause: () => void
    setSpeed: (m: number) => void
    toggleNight: () => void
    toggleAuto: () => void
    toggleOverride: () => void
    reset: () => void
    toggleMute: () => void
    setVolume: (v: number) => void
    unlockAudio: () => void
  }
}) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-card/80 px-4 py-2 backdrop-blur">
      {/* Identity */}
      <div className="flex items-center gap-2">
        <div className="flex h-8 w-8 items-center justify-center rounded bg-primary/15 text-primary">
          <TrainFront className="h-4 w-4" />
        </div>
        <div className="leading-tight">
          <div className="text-[12px] font-bold tracking-tight text-foreground">INTERLOCKING JN</div>
          <div className="text-[8px] uppercase tracking-[0.2em] text-muted-foreground">EI Dispatcher Control Office</div>
        </div>
      </div>

      {/* Clock */}
      <div className="flex items-center gap-2 rounded-md border border-border bg-background/60 px-3 py-1">
        <span className="font-mono text-lg font-bold tabular-nums text-accent">{snap.clock}</span>
        <span className="text-[9px] uppercase tracking-widest text-muted-foreground">{snap.night ? "Night" : "Day"}</span>
      </div>

      {/* Playback */}
      <div className="flex items-center gap-1.5">
        <CtrlButton onClick={actions.togglePause} active={!snap.paused} variant="success">
          {snap.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
          {snap.paused ? "Run" : "Pause"}
        </CtrlButton>

        <div className="flex items-center gap-1 rounded border border-border bg-background/60 p-0.5">
          <Gauge className="ml-1 h-3.5 w-3.5 text-muted-foreground" />
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => actions.setSpeed(s)}
              className={`rounded px-2 py-1 text-[11px] font-semibold tabular-nums transition-colors ${
                snap.speedMul === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {s}x
            </button>
          ))}
        </div>

        <CtrlButton onClick={actions.toggleNight} variant="accent">
          {snap.night ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          {snap.night ? "Day" : "Night"}
        </CtrlButton>
      </div>

      {/* Modes */}
      <div className="flex items-center gap-1.5">
        <CtrlButton onClick={actions.toggleAuto} active={snap.autoMode} title="Auto-set arrival routes">
          <Cpu className="h-3.5 w-3.5" />
          Auto
        </CtrlButton>
        <CtrlButton onClick={actions.toggleOverride} active={snap.overrideMode} variant="danger" title="Bypass interlocking safety">
          <Zap className="h-3.5 w-3.5" />
          Override
        </CtrlButton>
        <CtrlButton onClick={actions.reset} variant="danger">
          <RotateCcw className="h-3.5 w-3.5" />
          Reset
        </CtrlButton>
      </div>

      {/* Audio */}
      <div className="flex items-center gap-1.5 rounded-md border border-border bg-background/60 px-2 py-1">
        <button
          type="button"
          onClick={async () => { await actions.unlockAudio(); actions.toggleMute() }}
          className="flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
          title={snap.muted ? "Unmute" : "Mute"}
        >
          {snap.muted ? <VolumeX className="h-3.5 w-3.5 text-destructive" /> : <Volume2 className="h-3.5 w-3.5 text-chart-3" />}
        </button>
        <input
          type="range" min={0} max={1} step={0.01}
          value={snap.muted ? 0 : snap.volume}
          onChange={(e) => { const v = Number(e.target.value); actions.setVolume(v); if (v > 0 && snap.muted) actions.toggleMute() }}
          onClick={actions.unlockAudio}
          className="h-1 w-20 cursor-pointer accent-primary"
          aria-label="Volume"
        />
        <span className="w-6 text-right font-mono text-[10px] tabular-nums text-muted-foreground">
          {Math.round((snap.muted ? 0 : snap.volume) * 100)}
        </span>
      </div>

      {/* Stats */}
      <div className="ml-auto flex items-center gap-3 text-[11px]">
        <Stat label="Active" value={snap.stats.total - snap.stats.stabled} />
        <Stat label="Stabled" value={snap.stats.stabled} tone="accent" />
        <Stat label="Through" value={snap.stats.through} tone="accent" />
        <Stat label="Routes" value={snap.stats.activeRoutes} tone="accent" />
        <Stat label="Cleared" value={snap.stats.cleared} tone="success" />
        <Stat label="Refusals" value={snap.stats.conflicts} tone="danger" />
      </div>
    </header>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "accent" | "success" | "danger" }) {
  const color =
    tone === "accent" ? "text-accent" : tone === "success" ? "text-chart-3" : tone === "danger" ? "text-destructive" : "text-foreground"
  return (
    <div className="flex flex-col items-center leading-none">
      <span className={`font-mono text-base font-bold tabular-nums ${color}`}>{value}</span>
      <span className="text-[8px] uppercase tracking-widest text-muted-foreground">{label}</span>
    </div>
  )
}
