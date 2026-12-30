"use client"

import { useState } from "react"
import type { Simulation } from "@/hooks/use-simulation"
import type { Train } from "@/lib/sim/train"
import { TRAIN_PRESETS } from "@/lib/sim/train"
import type { Direction, TrainType } from "@/lib/sim/types"
import { Btn, Panel, Select } from "./panel"

const TONE = { moving: "text-clear", waiting: "text-route", stopped: "text-destructive", idle: "text-muted-foreground" } as const

export function TrainPanel({ sim }: { sim: Simulation }) {
  const { engine, selection, setSelection } = sim
  const [adding, setAdding] = useState(false)
  return (
    <Panel title="Trains" right={<Btn active={adding} onClick={() => setAdding(!adding)}>Add train</Btn>}>
      {adding && <AddTrain sim={sim} onDone={() => setAdding(false)} />}
      <ul className="space-y-1">
        {engine.trains.map((t) => {
          const open = selection.train === t.id
          const report = engine.report(t)
          return (
            <li key={t.id} className={open ? "rounded-md border border-primary" : "rounded-md border"}>
              <button type="button" aria-expanded={open} className="w-full px-2.5 py-1.5 text-left hover:bg-secondary/60"
                onClick={() => setSelection({ entry: null, destination: null, point: null, train: open ? null : t.id })}>
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-[13px]"><b className="font-mono">{t.id}</b> {t.cfg.name}</span>
                  <span className={`text-xs ${TONE[report.tone]}`}>{report.state}</span>
                </span>
                <span className="flex justify-between gap-2 text-xs text-muted-foreground">
                  <span className="truncate">In {[...engine.sectionsUnder(t)].reverse().join(", ")}</span>
                  <span className="font-mono tabular-nums">{Math.round(t.speed * 3.6)} km/h</span>
                </span>
                <span className="block text-xs leading-snug">{report.reason}</span>
              </button>
              {open && <TrainControls sim={sim} train={t} />}
            </li>
          )
        })}
      </ul>
      {engine.trains.length === 0 && <p className="text-xs text-muted-foreground">No trains. Add one to begin.</p>}
      {engine.pending.length > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          Waiting for a clear approach: {engine.pending.map((p) => `${p.id} from ${p.dir === "UP" ? "West" : "East"}`).join(", ")}
        </p>
      )}
    </Panel>
  )
}

function TrainControls({ sim, train }: { sim: Simulation; train: Train }) {
  const { engine, act, setSelection } = sim
  const signal = engine.lookAhead(train).signal
  const destination = train.destination
  const route = signal && destination ? engine.layout.routes[`${signal}-${destination}`] : null
  return (
    <div className="space-y-2.5 border-t p-2.5">
      <div className="grid grid-cols-2 gap-2">
        <Select label="Destination" value={destination ?? ""} onChange={(e) => act(() => engine.assignDestination(train.id, e.target.value))}>
          {!destination && <option value="">Not booked</option>}
          {[...new Set([...engine.destinationsFor(train), ...(destination ? [destination] : [])])].map((d) => (
            <option key={d} value={d}>{engine.destinationName(d)}</option>
          ))}
        </Select>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Top speed {Math.round(train.speedLimit)} km/h
          <input type="range" min={10} max={train.cfg.maxSpeed} step={5} value={train.speedLimit} className="h-8 accent-primary"
            onChange={(e) => act(() => engine.setTrainSpeed(train.id, Number(e.target.value)))} />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {route && !engine.interlocking.unusedRouteFrom(route.entry) && (
          <Btn variant="primary" onClick={() => setSelection({ entry: route.entry, destination: route.destination, point: null, train: null })}>
            Plan route {route.label}
          </Btn>
        )}
        <Btn active={train.held} onClick={() => act(() => engine.holdTrain(train.id, !train.held))}>{train.held ? "Release" : "Hold"}</Btn>
        <Btn variant="danger" onClick={() => act(() => engine.emergencyStop(train.id, !train.emergency))}>
          {train.emergency ? "Release brake" : "Emergency stop"}
        </Btn>
        <Btn variant="danger" onClick={() => act(() => engine.removeTrain(train.id))}>Remove</Btn>
      </div>
    </div>
  )
}

function AddTrain({ sim, onDone }: { sim: Simulation; onDone: () => void }) {
  const { engine, act } = sim
  const [type, setType] = useState<TrainType>("PASSENGER")
  const [dir, setDir] = useState<Direction>("DOWN")
  const [wanted, setWanted] = useState("PF3")
  const options = engine.arrivalDestinations(dir)
  const destination = options.includes(wanted) ? wanted : options[0]
  return (
    <div className="mb-3 grid grid-cols-2 gap-2 border-b pb-3">
      <Select label="Type" value={type} onChange={(e) => setType(e.target.value as TrainType)}>
        {Object.entries(TRAIN_PRESETS).map(([k, c]) => <option key={k} value={k}>{c.name} ({c.loco})</option>)}
      </Select>
      <Select label="Arrives from" value={dir} onChange={(e) => setDir(e.target.value as Direction)}>
        <option value="UP">West, on Up Main</option>
        <option value="DOWN">East, on Down Main</option>
      </Select>
      <Select label="Destination" value={destination} onChange={(e) => setWanted(e.target.value)}>
        {options.map((d) => (
          <option key={d} value={d}>{d === "EAST" || d === "WEST" ? `Through to ${engine.destinationName(d)}` : engine.destinationName(d)}</option>
        ))}
      </Select>
      <Btn variant="primary" className="self-end" onClick={() => act(() => { engine.introduceTrain(type, dir, destination); onDone() })}>Add</Btn>
    </div>
  )
}
