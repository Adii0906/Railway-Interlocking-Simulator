"use client"

import { Check, X } from "lucide-react"
import { routeIdFor, type Simulation } from "@/hooks/use-simulation"
import type { ActiveRoute } from "@/lib/sim/interlocking"
import type { Engine } from "@/lib/sim/engine"
import { Btn, Panel, Select } from "./panel"

export function DispatcherPanel({ sim }: { sim: Simulation }) {
  const { engine, selection, setSelection, act } = sim
  const { layout, interlocking } = engine
  const routes = Object.values(layout.routes)
  const entries = Object.values(layout.signals).filter((s) => routes.some((r) => r.entry === s.id))
  const exits = routes.filter((r) => r.entry === selection.entry)
  const id = routeIdFor(selection)
  const route = id ? layout.routes[id] : null
  const isActive = id !== null && interlocking.active.has(id)
  const check = route && !isActive ? interlocking.check(route.id) : null

  const choose = (entry: string | null, destination: string | null) =>
    setSelection({ entry, destination, point: null, train: null })

  return (
    <Panel title="Set a route">
      <div className="grid grid-cols-2 gap-2">
        <Select label="From signal" value={selection.entry ?? ""} onChange={(e) => choose(e.target.value || null, null)}>
          <option value="">Choose</option>
          {(["UP", "DOWN"] as const).map((dir) => (
            <optgroup key={dir} label={dir === "UP" ? "Up, towards East" : "Down, towards West"}>
              {entries.filter((s) => s.dir === dir).map((s) => <option key={s.id} value={s.id}>{s.id} {s.name}</option>)}
            </optgroup>
          ))}
        </Select>
        <Select label="To" value={selection.destination ?? ""} disabled={!selection.entry}
          onChange={(e) => choose(selection.entry, e.target.value || null)}>
          <option value="">Choose</option>
          {exits.map((r) => (
            <option key={r.id} value={r.destination}>
              {interlocking.check(r.id).ok ? "" : "✕ "}{engine.destinationName(r.destination)}
            </option>
          ))}
        </Select>
      </div>

      {route && check && (
        <div className="mt-2.5 space-y-1.5 text-xs leading-snug">
          {check.ok ? (
            <p className="flex gap-1.5 text-primary"><Check className="mt-px size-3.5 shrink-0" />
              {check.pointsToMove.length
                ? `Available. Will move ${check.pointsToMove.map((p) => `${p.id} to ${p.position}`).join(", ")}.`
                : "Available. No points need to move."}
            </p>
          ) : check.blockers.map((b) => (
            <p key={b.message} className="flex gap-1.5 text-blocked"><X className="mt-px size-3.5 shrink-0" />{b.message}</p>
          ))}
          <p className="text-muted-foreground">
            Track {route.sections.join(", ")}{route.overlap && `. Overlap ${route.overlap.section}`}
            {route.flankSignals.length > 0 && `. ${route.flankSignals.join(", ")} held at danger for flank protection`}.
          </p>
        </div>
      )}

      <div className="mt-2.5 flex gap-2">
        <Btn variant="primary" className="flex-1" disabled={!route || isActive}
          onClick={() => act(() => { if (engine.setRoute(route!.id).ok) choose(null, null) })}>
          {isActive ? "Route already set" : "Request route"}
        </Btn>
        <Btn disabled={!selection.entry} onClick={() => choose(null, null)}>Clear</Btn>
      </div>

      <h3 className="mt-4 mb-1.5 text-xs font-semibold text-muted-foreground">Active routes ({interlocking.active.size})</h3>
      {interlocking.active.size === 0 && <p className="text-xs text-muted-foreground">None. All controlled signals are at danger.</p>}
      <ul className="divide-y">
        {[...interlocking.active.values()].map((ar) => (
          <li key={ar.id} className="flex items-center justify-between gap-2 py-1.5">
            <div className="min-w-0">
              <div className="font-mono text-[13px] font-semibold text-route">{layout.routes[ar.id].label}</div>
              <div className="text-xs text-muted-foreground">{phaseText(engine, ar)}</div>
            </div>
            <Btn disabled={ar.phase === "IN_USE" || ar.phase === "TIMED_RELEASE"} onClick={() => act(() => engine.cancelRoute(ar.id))}>Cancel</Btn>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function phaseText(engine: Engine, ar: ActiveRoute): string {
  const def = engine.layout.routes[ar.id]
  const left = (until: number) => `${Math.max(0, Math.ceil(until - engine.time))} s`
  switch (ar.phase) {
    case "SETTING": return engine.paused ? "Points waiting: simulation is paused" : "Points moving"
    case "LOCKED": return `Locked. ${def.entry} cleared`
    case "TIMED_RELEASE": return `Approach locked, releases in ${left(ar.releaseAt!)}`
    case "IN_USE":
      return ar.overlapReleaseAt !== null ? `Train in ${def.destination}. Overlap releases in ${left(ar.overlapReleaseAt)}`
        : `Train on route. ${ar.released.size} of ${def.sections.length} sections released`
  }
}
