"use client"

import { Hand, Octagon, Trash2, MousePointerClick } from "lucide-react"
import { Panel, CtrlButton } from "./panel"
import type { SimSnapshot } from "@/hooks/use-simulation"
import type { Selection } from "@/lib/render/renderer"

export function InspectorPanel({
  snap,
  selected,
  actions,
}: {
  snap: SimSnapshot
  selected: Selection | null
  actions: {
    throwPoint: (id: string) => void
    setPlatformClosed: (k: number, c: boolean) => void
    holdTrain: (id: string, h: boolean) => void
    emergencyStop: (id: string, on: boolean) => void
    removeTrain: (id: string) => void
  }
}) {
  return (
    <Panel title="Inspector" icon={<MousePointerClick className="h-3.5 w-3.5" />} className="shrink-0">
      {!selected && (
        <p className="py-3 text-center text-[11px] leading-relaxed text-muted-foreground">
          Click any element — train, signal, point, platform, yard siding or track circuit — to inspect and control it.
        </p>
      )}
      {selected?.kind === "train"    && <TrainInspector snap={snap} id={selected.id} actions={actions} />}
      {selected?.kind === "signal"   && <KV rows={signalRows(snap, selected.id)} />}
      {selected?.kind === "point"    && (
        <div className="flex flex-col gap-2">
          <KV rows={pointRows(snap, selected.id)} />
          <CtrlButton onClick={() => actions.throwPoint(selected.id)}>Throw Point {selected.id}</CtrlButton>
        </div>
      )}
      {selected?.kind === "platform" && <PlatformInspector snap={snap} id={selected.id} actions={actions} />}
      {selected?.kind === "yard"     && <YardSidingInspector snap={snap} id={selected.id} />}
      {selected?.kind === "block"    && (
        <KV rows={[["Track Circuit", selected.id], ["Occupancy", "see mimic"]]} />
      )}
    </Panel>
  )
}

function TrainInspector({
  snap, id, actions,
}: {
  snap: SimSnapshot
  id: string
  actions: { holdTrain: (id: string, h: boolean) => void; emergencyStop: (id: string, on: boolean) => void; removeTrain: (id: string) => void }
}) {
  const tr = snap.trains.find((t) => t.id === id)
  if (!tr) return <p className="text-[11px] text-muted-foreground">Train has left the section.</p>
  const kmh = Math.round(tr.speed * 0.9)
  const rows: [string, string][] = [
    ["Service", tr.number],
    ["Class", tr.type],
    ["Status", tr.status.replace(/_/g, " ")],
    ["Location", tr.stabled ? `Yard (${tr.yardSiding ?? "—"})` : tr.through ? "Through Running" : (tr.dir === "LEFT" ? "W→E (UP)" : "E→W (DN)")],
    ["Speed", `${kmh} km/h`],
  ]
  if (!tr.stabled) rows.push(["Target", tr.through ? "Pass through" : `Platform ${tr.platform}`])
  if (tr.status === "DWELLING") rows.push(["Dwell left", `${Math.ceil(tr.dwell)}s`])
  return (
    <div className="flex flex-col gap-2.5">
      <KV rows={rows} />
      <div className="grid grid-cols-2 gap-1.5">
        <CtrlButton active={tr.held} onClick={() => actions.holdTrain(id, !tr.held)}>
          <Hand className="h-3.5 w-3.5" />
          {tr.held ? "Held" : "Hold"}
        </CtrlButton>
        <CtrlButton active={tr.emergency} variant="danger" onClick={() => actions.emergencyStop(id, !tr.emergency)}>
          <Octagon className="h-3.5 w-3.5" />
          E-Stop
        </CtrlButton>
      </div>
      <CtrlButton variant="danger" onClick={() => actions.removeTrain(id)}>
        <Trash2 className="h-3.5 w-3.5" />
        Remove from Simulation
      </CtrlButton>
    </div>
  )
}

function PlatformInspector({
  snap, id, actions,
}: {
  snap: SimSnapshot
  id: string
  actions: { setPlatformClosed: (k: number, c: boolean) => void }
}) {
  const k = Number(id.replace("P", ""))
  const plat = snap.platforms.find((p) => p.index === k)
  if (!plat) return null
  return (
    <div className="flex flex-col gap-2">
      <KV rows={[["Platform", `PF ${k}`], ["Type", plat.isMain ? "Main line" : "Loop"], ["Status", plat.status]]} />
      <CtrlButton variant="danger" active={plat.closed} onClick={() => actions.setPlatformClosed(k, !plat.closed)}>
        {plat.closed ? "Re-open Platform" : "Close Platform"}
      </CtrlButton>
    </div>
  )
}

function YardSidingInspector({ snap, id }: { snap: SimSnapshot; id: string }) {
  const siding = snap.yardSidings?.find((s) => s.id === id)
  if (!siding) return null
  const tr = snap.trains.find((t) => t.yardSiding === siding.blockId)
  return (
    <KV rows={[
      ["Siding", id],
      ["Label", siding.label],
      ["Section", siding.section.replace("_", " ")],
      ["Purpose", siding.purpose.replace(/_/g, " ")],
      ["Status", siding.occupied ? "OCCUPIED" : "FREE"],
      ["Train", tr ? `${tr.number} (${tr.type})` : "—"],
    ]} />
  )
}

function signalRows(snap: SimSnapshot, id: string): [string, string][] {
  const s = snap.signals.find((x) => x.id === id)
  return [["Signal", id], ["Type", s?.kind ?? "-"], ["Aspect", (s?.aspect ?? "-").replace(/_/g, " ")]]
}

function pointRows(snap: SimSnapshot, id: string): [string, string][] {
  const p = snap.points.find((x) => x.id === id)
  return [["Point", id], ["Position", p?.moving ? "MOVING" : (p?.state ?? "-")], ["Locked by", p?.locked ?? "— free —"]]
}

function KV({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="flex flex-col gap-1">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-center justify-between gap-3 border-b border-border/50 pb-1 last:border-0">
          <dt className="text-[10px] uppercase tracking-widest text-muted-foreground">{k}</dt>
          <dd className="font-mono text-[11px] font-semibold text-foreground">{v}</dd>
        </div>
      ))}
    </dl>
  )
}
