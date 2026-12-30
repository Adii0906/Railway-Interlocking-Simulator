"use client"

import { useEffect, useRef, useState } from "react"
import type { Simulation } from "@/hooks/use-simulation"
import { ASPECT, AspectDot, Btn, Panel } from "./panel"

const TABS = ["Points", "Signals", "Track"] as const

export function StatusPanel({ sim }: { sim: Simulation }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Points")
  const { point } = sim.selection
  useEffect(() => { if (point) setTab("Points") }, [point])
  return (
    <Panel title="Live status" right={
      <div className="flex gap-1" role="group" aria-label="Status view">
        {TABS.map((t) => <Btn key={t} active={tab === t} onClick={() => setTab(t)}>{t}</Btn>)}
      </div>
    }>
      {tab === "Points" ? <Points sim={sim} /> : tab === "Signals" ? <Signals sim={sim} /> : <Track sim={sim} />}
    </Panel>
  )
}

function Points({ sim }: { sim: Simulation }) {
  const { engine, selection, act } = sim
  const { interlocking, layout } = engine
  const selected = useRef<HTMLLIElement>(null)
  useEffect(() => { selected.current?.scrollIntoView({ block: "nearest" }) }, [selection.point])
  return (
    <ul className="divide-y">
      {Object.values(layout.points).map((p) => {
        const st = interlocking.points[p.id]
        const lock = interlocking.pointLock(p.id)
        const under = p.ends.map((e) => e.section).find((s) => interlocking.occupied.has(s))
        const other = st.position === "NORMAL" ? "REVERSE" : "NORMAL"
        const state = st.moving ? `Moving to ${st.target}` : lock ? `Locked: ${lock.route}` : under ? `Held: ${under} occupied` : "Free"
        const isSelected = selection.point === p.id
        return (
          <li key={p.id} ref={isSelected ? selected : undefined}
            className={`flex items-center gap-2 px-1 py-1 ${isSelected ? "bg-secondary outline outline-primary" : ""}`}>
            <span className="w-8 font-mono text-[13px] font-semibold">{p.id}</span>
            <span className="w-16 font-mono text-xs">{st.moving ? "MOVING" : st.position}</span>
            <span title={p.description} className={`min-w-0 flex-1 truncate text-xs ${lock ? "text-route" : under ? "text-occupied" : "text-muted-foreground"}`}>{state}</span>
            <Btn title={p.description} onClick={() => act(() => engine.operatePoint(p.id))}>To {other}</Btn>
          </li>
        )
      })}
    </ul>
  )
}

function Signals({ sim }: { sim: Simulation }) {
  const { interlocking, layout } = sim.engine
  return (
    <ul className="divide-y">
      {Object.values(layout.signals).map((s) => (
        <li key={s.id} className="flex items-baseline gap-2 px-1 py-1 text-xs">
          <span className="w-8 shrink-0 font-mono text-[13px] font-semibold">{s.id}</span>
          <span className="flex w-20 shrink-0 items-center gap-1.5"><AspectDot aspect={interlocking.aspects[s.id]} />{ASPECT[interlocking.aspects[s.id]].name}</span>
          <span className="min-w-0 text-muted-foreground">{s.name}: {interlocking.explainAspect(s.id)}</span>
        </li>
      ))}
    </ul>
  )
}

function Track({ sim }: { sim: Simulation }) {
  const { engine, act } = sim
  const { interlocking, layout } = engine
  return (
    <>
      <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Roads</h3>
      <ul className="mb-3 divide-y">
        {Object.values(layout.roads).map((r) => {
          const blocked = interlocking.blockedRoads.has(r.id)
          const train = engine.trainIn(r.section)
          return (
            <li key={r.id} className="flex items-center gap-2 px-1 py-1 text-xs">
              <span className="w-8 font-mono text-[13px] font-semibold">{r.id}</span>
              <span className="min-w-0 flex-1 truncate">{r.name}</span>
              <span className={blocked ? "text-blocked" : train ? "text-occupied" : "text-muted-foreground"}>
                {blocked ? "Blocked" : train ? `${train.id}` : "Clear"}
              </span>
              <Btn onClick={() => act(() => engine.setRoadBlocked(r.id, !blocked))}>{blocked ? "Reopen" : "Block"}</Btn>
            </li>
          )
        })}
      </ul>
      <h3 className="mb-1 text-xs font-semibold text-muted-foreground">Track sections</h3>
      <ul className="grid grid-cols-2 gap-x-3 text-xs">
        {Object.keys(layout.sections).sort().map((s) => {
          const train = engine.trainIn(s)
          const route = interlocking.sectionRoute(s) ?? interlocking.sectionOverlap(s)
          return (
            <li key={s} className="flex justify-between border-b py-0.5">
              <span className="font-mono">{s}</span>
              <span className={train ? "text-occupied" : route ? "text-route" : "text-muted-foreground"}>
                {train ? `Occupied ${train.id}` : route ? "Reserved" : "Clear"}
              </span>
            </li>
          )
        })}
      </ul>
    </>
  )
}

const LEVEL = { info: "text-foreground/85", ok: "text-clear", warn: "text-route", refused: "text-blocked" } as const

export function EventLog({ sim }: { sim: Simulation }) {
  const { log, refusals, departed } = sim.engine
  return (
    <Panel title="Event log" right={<span className="text-xs text-muted-foreground">{departed} departed, {refusals} refused</span>}>
      <ol className="space-y-1 text-xs leading-snug">
        {[...log].reverse().slice(0, 150).map((e) => (
          <li key={e.id} className="flex gap-2">
            <time className="shrink-0 font-mono text-muted-foreground tabular-nums">{e.t}</time>
            <span className={LEVEL[e.level]}>{e.msg}</span>
          </li>
        ))}
      </ol>
    </Panel>
  )
}
