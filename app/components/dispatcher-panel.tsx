"use client"

import { useState } from "react"
import { Route, Plus, Waypoints, TrafficCone, ArrowRight, ArrowLeft } from "lucide-react"
import { Panel, CtrlButton } from "./panel"
import type { SimSnapshot } from "@/hooks/use-simulation"
import type { TrainType } from "@/lib/sim/types"

const ASPECT_DOT: Record<string, string> = {
  RED: "bg-destructive shadow-[0_0_6px] shadow-destructive",
  YELLOW: "bg-chart-4 shadow-[0_0_6px] shadow-chart-4",
  DOUBLE_YELLOW: "bg-chart-4 shadow-[0_0_6px] shadow-chart-4",
  GREEN: "bg-chart-3 shadow-[0_0_6px] shadow-chart-3",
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

  const activeSet = new Set(snap.activeRoutes)

  const spawnThrough = spawnPlat === 0

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Spawn trains */}
      <Panel title="Introduce Train" icon={<Plus className="h-3.5 w-3.5" />} className="shrink-0">
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-3 gap-1.5">
            {(["PASSENGER", "EXPRESS", "FREIGHT"] as TrainType[]).map((t) => (
              <CtrlButton key={t} active={spawnType === t} onClick={() => setSpawnType(t)}>
                {t.slice(0, 4)}
              </CtrlButton>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <CtrlButton active={spawnDir === "LEFT"} onClick={() => setSpawnDir("LEFT")} variant="accent">
              <ArrowRight className="mr-1 h-3 w-3" /> West
            </CtrlButton>
            <CtrlButton active={spawnDir === "RIGHT"} onClick={() => setSpawnDir("RIGHT")} variant="accent">
              East <ArrowLeft className="ml-1 h-3 w-3" />
            </CtrlButton>
          </div>
          <div>
            <div className="mb-1 text-[9px] uppercase tracking-widest text-muted-foreground">Target Platform</div>
            <div className="grid grid-cols-7 gap-1.5">
              <CtrlButton active={spawnThrough} onClick={() => setSpawnPlat(0)} variant="success">
                TH
              </CtrlButton>
              {[1, 2, 3, 4, 5, 6].map((k) => (
                <CtrlButton key={k} active={spawnPlat === k} onClick={() => setSpawnPlat(k)}>
                  {k}
                </CtrlButton>
              ))}
            </div>
          </div>
          <CtrlButton
            variant="success"
            onClick={() => actions.spawn(spawnType, spawnPlat, spawnDir)}
            className="py-2"
          >
            {spawnThrough ? "Dispatch Through" : `Dispatch to P${spawnPlat}`} · {spawnDir === "LEFT" ? "→ East" : "West ←"}
          </CtrlButton>
        </div>
      </Panel>

      {/* Route direction toggle */}
      <Panel title="Route Setting" icon={<Route className="h-3.5 w-3.5" />} className="shrink-0">
        <div className="mb-2 grid grid-cols-2 gap-1.5">
          <CtrlButton active={viewDir === "U"} onClick={() => setViewDir("U")}>
            <ArrowRight className="mr-1 h-3 w-3" /> UP Routes
          </CtrlButton>
          <CtrlButton active={viewDir === "D"} onClick={() => setViewDir("D")}>
            DN Routes <ArrowLeft className="ml-1 h-3 w-3" />
          </CtrlButton>
        </div>
        <div className="flex flex-col gap-1">
          <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-1.5 pb-1 text-[9px] uppercase tracking-widest text-muted-foreground">
            <span>PF</span>
            <span className="text-center">Arrival</span>
            <span className="text-center">Departure</span>
          </div>
          {[0, 1, 2, 3, 4, 5, 6].map((k) => {
            if (k === 0) {
              const thruId = viewDir === "U" ? "THRU_UP" : "THRU_DN"
              const on = activeSet.has(thruId)
              return (
                <div key="thru" className="mt-1 border-t border-border pt-1.5">
                  <div className="grid grid-cols-[auto_1fr] items-center gap-1.5">
                    <span className="w-5 text-center font-mono text-[10px] font-bold text-chart-3">TH</span>
                    <RouteCell
                      on={on}
                      onSet={() => actions.setRoute(thruId)}
                      onCancel={() => actions.cancelRoute(thruId)}
                      label={viewDir === "U" ? "THRU→" : "←THRU"}
                    />
                  </div>
                </div>
              )
            }
            const arr = `ARR_${viewDir}_P${k}`
            const dep = `DEP_${viewDir}_P${k}`
            const arrOn = activeSet.has(arr)
            const depOn = activeSet.has(dep)
            return (
              <div key={k} className="grid grid-cols-[auto_1fr_1fr] items-center gap-1.5">
                <span className="w-5 text-center font-mono text-xs font-bold text-foreground">{k}</span>
                <RouteCell on={arrOn} onSet={() => actions.setRoute(arr)} onCancel={() => actions.cancelRoute(arr)} label="ARR" />
                <RouteCell on={depOn} onSet={() => actions.setRoute(dep)} onCancel={() => actions.cancelRoute(dep)} label="DEP" />
              </div>
            )
          })}
        </div>
      </Panel>

      {/* Signals */}
      <Panel title="Signals" icon={<TrafficCone className="h-3.5 w-3.5" />} className="shrink-0">
        <div className="grid grid-cols-2 gap-1.5">
          {snap.signals.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelect("signal", s.id)}
              className="flex items-center justify-between gap-2 rounded border border-border bg-background/50 px-2 py-1.5 text-left transition-colors hover:border-primary/50"
            >
              <span className="font-mono text-[11px] font-semibold text-foreground">{s.id}</span>
              <span className="flex items-center gap-1.5">
                <span className={`h-2.5 w-2.5 rounded-full ${ASPECT_DOT[s.aspect] ?? "bg-muted"}`} />
              </span>
            </button>
          ))}
        </div>
      </Panel>

      {/* Points */}
      <Panel title="Points / Turnouts" icon={<Waypoints className="h-3.5 w-3.5" />} className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid grid-cols-2 gap-1.5">
          {snap.points.map((pt) => (
            <button
              key={pt.id}
              type="button"
              onClick={() => actions.throwPoint(pt.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                onSelect("point", pt.id)
              }}
              className={`flex items-center justify-between gap-1 rounded border px-2 py-1.5 text-left transition-colors ${
                pt.locked
                  ? "border-destructive/50 bg-destructive/10"
                  : pt.moving
                    ? "border-chart-4/60 bg-chart-4/10"
                    : "border-border bg-background/50 hover:border-primary/50"
              }`}
              title={pt.locked ? `Locked by ${pt.locked}` : "Click to throw"}
            >
              <span className="font-mono text-[10px] font-semibold text-foreground">{pt.id}</span>
              <span
                className={`font-mono text-[9px] font-bold uppercase ${
                  pt.moving ? "text-chart-4" : pt.state === "REVERSE" ? "text-accent" : "text-primary"
                }`}
              >
                {pt.moving ? "···" : pt.state === "REVERSE" ? "REV" : "NRM"}
              </span>
            </button>
          ))}
        </div>
      </Panel>
    </div>
  )
}

function RouteCell({
  on,
  onSet,
  onCancel,
  label,
}: {
  on: boolean
  onSet: () => void
  onCancel: () => void
  label: string
}) {
  return (
    <button
      type="button"
      onClick={on ? onCancel : onSet}
      className={`rounded border px-2 py-1 text-[10px] font-semibold uppercase tracking-wide transition-colors ${
        on
          ? "border-chart-1 bg-chart-1/20 text-chart-1 shadow-[0_0_8px] shadow-chart-1/30"
          : "border-border bg-background/50 text-muted-foreground hover:border-chart-1/50 hover:text-foreground"
      }`}
    >
      {on ? `${label} SET` : label}
    </button>
  )
}
