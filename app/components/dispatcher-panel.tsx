"use client"

import { useState } from "react"
import { Route, Plus, Waypoints, ArrowRight, ArrowLeft, Brain as Train } from "lucide-react"
import { Panel, CtrlButton } from "./panel"
import type { SimSnapshot } from "@/hooks/use-simulation"
import type { TrainType } from "@/lib/sim/types"

const ASPECT_DOT: Record<string, string> = {
  RED:          "bg-destructive shadow-[0_0_6px] shadow-destructive",
  YELLOW:       "bg-chart-4 shadow-[0_0_6px] shadow-chart-4",
  DOUBLE_YELLOW:"bg-chart-4 shadow-[0_0_6px] shadow-chart-4",
  GREEN:        "bg-chart-3 shadow-[0_0_6px] shadow-chart-3",
}

export function DispatcherPanel({
  snap,
  actions,
  onSelect,
}: {
  snap: SimSnapshot
  actions: {
    spawn: (type: TrainType, platform: number, dir?: "LEFT" | "RIGHT") => void
    setRoute: (id: string) => void
    cancelRoute: (id: string) => void
    throwPoint: (id: string) => void
  }
  onSelect: (kind: "signal" | "point", id: string) => void
}) {
  const [spawnType, setSpawnType] = useState<TrainType>("PASSENGER")
  const [spawnPlat, setSpawnPlat] = useState(3)
  const [spawnDir, setSpawnDir] = useState<"LEFT" | "RIGHT">("LEFT")
  const [viewDir, setViewDir] = useState<"U" | "D">("U")
  const [pointFilter, setPointFilter] = useState<"all"|"station"|"yard">("all")

  const activeSet = new Set(snap.activeRoutes)
  const spawnThrough = spawnPlat === 0

  // Group points by section
  const stationPoints = snap.points.filter((pt) =>
    pt.id.startsWith("PU_") || pt.id.startsWith("PD_") ||
    pt.id.startsWith("RU_") || pt.id.startsWith("RD_")
  )
  const upperYardPoints = snap.points.filter((pt) => pt.id.startsWith("UY_"))
  const lowerYardPoints = snap.points.filter((pt) => pt.id.startsWith("LY_"))

  const visiblePoints = pointFilter === "station"
    ? stationPoints
    : pointFilter === "yard"
      ? [...upperYardPoints, ...lowerYardPoints]
      : snap.points

  return (
    <div className="flex h-full flex-col gap-2 overflow-y-auto">
      {/* Spawn trains */}
      <Panel title="Introduce Train" icon={<Plus className="h-3.5 w-3.5" />} className="shrink-0">
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-4 gap-1">
            {(["PASSENGER","EXPRESS","FREIGHT","LOCO"] as TrainType[]).map((t) => (
              <CtrlButton key={t} active={spawnType === t} onClick={() => setSpawnType(t)} className="text-[9px]">
                {t.slice(0, 4)}
              </CtrlButton>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1">
            <CtrlButton active={spawnDir === "LEFT"} onClick={() => setSpawnDir("LEFT")} variant="accent">
              <ArrowRight className="mr-1 h-3 w-3" /> West
            </CtrlButton>
            <CtrlButton active={spawnDir === "RIGHT"} onClick={() => setSpawnDir("RIGHT")} variant="accent">
              East <ArrowLeft className="ml-1 h-3 w-3" />
            </CtrlButton>
          </div>
          <div>
            <div className="mb-1 text-[9px] uppercase tracking-widest text-muted-foreground">Target Platform</div>
            <div className="grid grid-cols-5 gap-1">
              <CtrlButton active={spawnThrough} onClick={() => setSpawnPlat(0)} variant="success" className="text-[9px]">TH</CtrlButton>
              {[1,2,3,4].map((k) => (
                <CtrlButton key={k} active={spawnPlat === k} onClick={() => setSpawnPlat(k)} className="text-[9px]">{k}</CtrlButton>
              ))}
            </div>
            <div className="mt-1 grid grid-cols-4 gap-1">
              {[5,6,7,8].map((k) => (
                <CtrlButton key={k} active={spawnPlat === k} onClick={() => setSpawnPlat(k)} className="text-[9px]">{k}</CtrlButton>
              ))}
            </div>
          </div>
          <CtrlButton
            variant="success"
            onClick={() => actions.spawn(spawnType, spawnPlat, spawnDir)}
            className="py-1.5"
          >
            <Train className="h-3 w-3" />
            {spawnThrough ? "Dispatch Through" : `→ P${spawnPlat}`} · {spawnDir === "LEFT" ? "W→E" : "E→W"}
          </CtrlButton>
        </div>
      </Panel>

      {/* Route Setting */}
      <Panel title="Route Setting" icon={<Route className="h-3.5 w-3.5" />} className="shrink-0">
        <div className="mb-2 grid grid-cols-2 gap-1">
          <CtrlButton active={viewDir === "U"} onClick={() => setViewDir("U")} className="text-[10px]">
            <ArrowRight className="mr-1 h-3 w-3" /> UP
          </CtrlButton>
          <CtrlButton active={viewDir === "D"} onClick={() => setViewDir("D")} className="text-[10px]">
            DN <ArrowLeft className="ml-1 h-3 w-3" />
          </CtrlButton>
        </div>
        <div className="flex flex-col gap-0.5">
          <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-1 pb-1 text-[8px] uppercase tracking-widest text-muted-foreground">
            <span className="w-5">PF</span>
            <span className="text-center">ARR</span>
            <span className="text-center">DEP</span>
          </div>
          {/* Through route */}
          {(() => {
            const thruId = viewDir === "U" ? "THRU_UP" : "THRU_DN"
            const on = activeSet.has(thruId)
            return (
              <div className="mb-1 border-t border-border pt-1">
                <div className="grid grid-cols-[auto_1fr] items-center gap-1">
                  <span className="w-5 text-center font-mono text-[9px] font-bold text-chart-3">TH</span>
                  <RouteCell on={on} onSet={() => actions.setRoute(thruId)} onCancel={() => actions.cancelRoute(thruId)} label={viewDir === "U" ? "THRU→" : "←THRU"} />
                </div>
              </div>
            )
          })()}
          {/* Platform routes */}
          {[1,2,3,4,5,6,7,8].map((k) => {
            const arr = `ARR_${viewDir}_P${k}`
            const dep = `DEP_${viewDir}_P${k}`
            return (
              <div key={k} className="grid grid-cols-[auto_1fr_1fr] items-center gap-1">
                <span className="w-5 text-center font-mono text-[10px] font-bold text-foreground">{k}</span>
                <RouteCell on={activeSet.has(arr)} onSet={() => actions.setRoute(arr)} onCancel={() => actions.cancelRoute(arr)} label="ARR" />
                <RouteCell on={activeSet.has(dep)} onSet={() => actions.setRoute(dep)} onCancel={() => actions.cancelRoute(dep)} label="DEP" />
              </div>
            )
          })}
        </div>
      </Panel>

      {/* Signals */}
      <Panel title="Signals" icon={<div className="h-2.5 w-2.5 rounded-full bg-chart-3" />} className="shrink-0">
        <div className="grid grid-cols-2 gap-1">
          {snap.signals.slice(0, 6).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelect("signal", s.id)}
              className="flex items-center justify-between gap-1 rounded border border-border bg-background/50 px-2 py-1 text-left transition-colors hover:border-primary/50"
            >
              <span className="font-mono text-[10px] font-semibold text-foreground">{s.id}</span>
              <span className={`h-2 w-2 rounded-full ${ASPECT_DOT[s.aspect] ?? "bg-muted"}`} />
            </button>
          ))}
        </div>
        {snap.signals.length > 6 && (
          <details className="mt-1">
            <summary className="cursor-pointer text-[9px] text-muted-foreground uppercase tracking-widest">All signals ({snap.signals.length})</summary>
            <div className="mt-1 grid grid-cols-2 gap-1">
              {snap.signals.slice(6).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSelect("signal", s.id)}
                  className="flex items-center justify-between gap-1 rounded border border-border bg-background/50 px-2 py-1 text-left transition-colors hover:border-primary/50"
                >
                  <span className="font-mono text-[10px] font-semibold text-foreground">{s.id}</span>
                  <span className={`h-2 w-2 rounded-full ${ASPECT_DOT[s.aspect] ?? "bg-muted"}`} />
                </button>
              ))}
            </div>
          </details>
        )}
      </Panel>

      {/* Points / Turnouts */}
      <Panel title="Points / Turnouts" icon={<Waypoints className="h-3.5 w-3.5" />} className="min-h-0 flex-1">
        <div className="mb-1.5 grid grid-cols-3 gap-1">
          {(["all","station","yard"] as const).map((f) => (
            <CtrlButton key={f} active={pointFilter === f} onClick={() => setPointFilter(f)} className="text-[9px]">
              {f === "all" ? "All" : f === "station" ? "Station" : "Yard"}
            </CtrlButton>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1">
          {visiblePoints.map((pt) => (
            <button
              key={pt.id}
              type="button"
              onClick={() => actions.throwPoint(pt.id)}
              onContextMenu={(e) => { e.preventDefault(); onSelect("point", pt.id) }}
              className={`flex items-center justify-between gap-1 rounded border px-1.5 py-1 text-left transition-colors ${
                pt.locked
                  ? "border-destructive/50 bg-destructive/10"
                  : pt.moving
                    ? "border-chart-4/60 bg-chart-4/10"
                    : "border-border bg-background/50 hover:border-primary/50"
              }`}
              title={pt.locked ? `Locked by ${pt.locked}` : "Click to throw"}
            >
              <span className="font-mono text-[9px] font-semibold text-foreground">{pt.id}</span>
              <span className={`font-mono text-[8px] font-bold uppercase ${
                pt.moving ? "text-chart-4" : pt.state === "REVERSE" ? "text-accent" : "text-primary"
              }`}>
                {pt.moving ? "···" : pt.state === "REVERSE" ? "REV" : "NRM"}
              </span>
            </button>
          ))}
        </div>
      </Panel>
    </div>
  )
}

function RouteCell({ on, onSet, onCancel, label }: { on: boolean; onSet: () => void; onCancel: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={on ? onCancel : onSet}
      className={`rounded border px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide transition-colors ${
        on
          ? "border-chart-1 bg-chart-1/20 text-chart-1 shadow-[0_0_8px] shadow-chart-1/30"
          : "border-border bg-background/50 text-muted-foreground hover:border-chart-1/50 hover:text-foreground"
      }`}
    >
      {on ? `${label} ●` : label}
    </button>
  )
}
