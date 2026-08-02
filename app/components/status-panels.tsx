"use client"

import { useEffect, useRef } from "react"
import { List, LayoutGrid, ScrollText, ArrowLeft, ArrowRight, Warehouse } from "lucide-react"
import { Panel } from "./panel"
import type { SimSnapshot } from "@/hooks/use-simulation"
import type { Selection } from "@/lib/render/renderer"

const STATUS_COLOR: Record<string, string> = {
  EMPTY:    "text-muted-foreground",
  ARRIVING: "text-primary",
  BOARDING: "text-chart-4",
  READY:    "text-chart-3",
  DEPARTING:"text-chart-3",
  OCCUPIED: "text-accent",
  CLOSED:   "text-destructive",
}

const TYPE_BADGE: Record<string, string> = {
  PASSENGER: "bg-primary/20 text-primary",
  EXPRESS:   "bg-accent/20 text-accent",
  FREIGHT:   "bg-chart-4/20 text-chart-4",
  LOCO:      "bg-destructive/20 text-destructive",
}

const PURPOSE_ICON: Record<string, string> = {
  loco_stable:    "L",
  carriage_stable:"C",
  goods:          "G",
  maintenance:    "M",
  holding:        "H",
}

export function TrainRoster({
  snap,
  selected,
  onSelect,
}: {
  snap: SimSnapshot
  selected: Selection | null
  onSelect: (id: string) => void
}) {
  const activePlats = snap.trains.filter((t) => !t.stabled)
  const stabledTrains = snap.trains.filter((t) => t.stabled)

  return (
    <Panel title="Train Roster" icon={<List className="h-3.5 w-3.5" />} className="min-h-0 flex-1">
      {activePlats.length === 0 && stabledTrains.length === 0 ? (
        <p className="py-4 text-center text-[11px] text-muted-foreground">No trains in section.</p>
      ) : (
        <div className="flex flex-col gap-1">
          {activePlats.length > 0 && (
            <>
              <div className="mb-0.5 text-[8px] uppercase tracking-widest text-muted-foreground">Active Movements</div>
              <ul className="flex flex-col gap-0.5">
                {activePlats.map((t) => <TrainRow key={t.id} t={t} selected={selected} onSelect={onSelect} />)}
              </ul>
            </>
          )}
          {stabledTrains.length > 0 && (
            <>
              <div className="mb-0.5 mt-1.5 border-t border-border/50 pt-1.5 text-[8px] uppercase tracking-widest text-muted-foreground">
                Yard / Stabled ({stabledTrains.length})
              </div>
              <ul className="flex flex-col gap-0.5">
                {stabledTrains.map((t) => <TrainRow key={t.id} t={t} selected={selected} onSelect={onSelect} />)}
              </ul>
            </>
          )}
        </div>
      )}
    </Panel>
  )
}

function TrainRow({
  t,
  selected,
  onSelect,
}: {
  t: SimSnapshot["trains"][0]
  selected: Selection | null
  onSelect: (id: string) => void
}) {
  const sel = selected?.kind === "train" && selected.id === t.id
  const kmh = Math.round(t.speed * 0.9)
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(t.id)}
        className={`flex w-full items-center gap-1.5 rounded border px-1.5 py-1 text-left transition-colors ${
          sel ? "border-primary bg-primary/10" : "border-border bg-background/40 hover:border-primary/40"
        }`}
      >
        <span className={`shrink-0 rounded px-1 py-0.5 text-[7px] font-bold uppercase tracking-wide ${TYPE_BADGE[t.type] ?? ""}`}>
          {t.type.slice(0, 3)}
        </span>
        <span className="font-mono text-[11px] font-bold text-foreground">{t.number}</span>
        {t.stabled ? (
          <span className="rounded bg-chart-3/10 px-1 py-0.5 text-[7px] font-bold uppercase text-chart-3/70">STB</span>
        ) : t.through ? (
          <span className="rounded bg-chart-3/15 px-1 py-0.5 text-[7px] font-bold uppercase text-chart-3">THRU</span>
        ) : (
          <span className="flex items-center gap-0.5 text-[8px] text-muted-foreground">
            {t.dir === "LEFT" ? <ArrowRight className="h-2.5 w-2.5" /> : <ArrowLeft className="h-2.5 w-2.5" />}
          </span>
        )}
        <span className="ml-auto flex items-center gap-1.5">
          {t.held && <span className="text-[8px] font-bold uppercase text-chart-4">HLD</span>}
          {t.emergency && <span className="text-[8px] font-bold uppercase text-destructive">STOP</span>}
          <span className="w-7 text-right font-mono text-[10px] tabular-nums text-muted-foreground">{kmh}</span>
          <span className="text-[8px] text-muted-foreground">km/h</span>
          {!t.stabled && (
            <span className="w-6 text-right text-[9px] font-semibold text-accent">
              {t.through ? "—" : `P${t.platform}`}
            </span>
          )}
        </span>
      </button>
    </li>
  )
}

export function PlatformBoard({
  snap,
  onSelect,
}: {
  snap: SimSnapshot
  onSelect: (id: string) => void
}) {
  return (
    <Panel title="Platform Board" icon={<LayoutGrid className="h-3.5 w-3.5" />} className="shrink-0">
      <div className="grid grid-cols-2 gap-1">
        {snap.platforms.map((p) => {
          const tr = snap.trains.find((t) => t.platform === p.index && !t.through && !t.stabled)
          return (
            <button
              key={p.index}
              type="button"
              onClick={() => onSelect(`P${p.index}`)}
              className="flex flex-col gap-0.5 rounded border border-border bg-background/40 px-1.5 py-1 text-left transition-colors hover:border-primary/40"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-bold text-foreground">
                  PF {p.index}
                  {p.isMain && <span className="ml-1 text-[7px] text-accent">MAIN</span>}
                </span>
                <span className={`text-[8px] font-bold uppercase ${STATUS_COLOR[p.status]}`}>{p.status}</span>
              </div>
              <span className="truncate font-mono text-[9px] text-muted-foreground">
                {tr ? `${tr.number} · ${tr.type.slice(0,4)}` : "—"}
              </span>
            </button>
          )
        })}
      </div>
    </Panel>
  )
}

export function YardBoard({ snap }: { snap: SimSnapshot }) {
  const upper = snap.yardSidings.filter((s) => s.section === "upper_yard")
  const lower = snap.yardSidings.filter((s) => s.section === "lower_yard")

  const stabledIn = (blockId: string) =>
    snap.trains.find((t) => t.yardSiding === blockId)

  return (
    <Panel title="Yard Status" icon={<Warehouse className="h-3.5 w-3.5" />} className="shrink-0">
      {/* Upper yard */}
      <div className="mb-1 text-[8px] uppercase tracking-widest text-chart-3/70">Upper Loco Yard</div>
      <div className="mb-2 grid grid-cols-2 gap-1">
        {upper.map((s) => {
          const tr = stabledIn(s.blockId)
          return (
            <div
              key={s.id}
              className={`flex flex-col gap-0.5 rounded border px-1.5 py-1 ${s.occupied ? "border-chart-4/50 bg-chart-4/10" : "border-border bg-background/40"}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[8px] font-bold uppercase text-muted-foreground">{PURPOSE_ICON[s.purpose]}</span>
                <span className={`text-[7px] font-bold uppercase ${s.occupied ? "text-chart-4" : "text-muted-foreground/50"}`}>
                  {s.occupied ? "OCC" : "FREE"}
                </span>
              </div>
              <span className="truncate text-[8px] text-muted-foreground">{s.label.replace("Upper Yard – ","")}</span>
              {tr && <span className="font-mono text-[9px] font-bold text-foreground">{tr.number}</span>}
            </div>
          )
        })}
      </div>
      {/* Lower yard */}
      <div className="mb-1 text-[8px] uppercase tracking-widest text-accent/70">Lower Depot Yard</div>
      <div className="grid grid-cols-2 gap-1">
        {lower.map((s) => {
          const tr = stabledIn(s.blockId)
          return (
            <div
              key={s.id}
              className={`flex flex-col gap-0.5 rounded border px-1.5 py-1 ${s.occupied ? "border-accent/50 bg-accent/10" : "border-border bg-background/40"}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[8px] font-bold uppercase text-muted-foreground">{PURPOSE_ICON[s.purpose]}</span>
                <span className={`text-[7px] font-bold uppercase ${s.occupied ? "text-accent" : "text-muted-foreground/50"}`}>
                  {s.occupied ? "OCC" : "FREE"}
                </span>
              </div>
              <span className="truncate text-[8px] text-muted-foreground">{s.label.replace("Lower Yard – ","")}</span>
              {tr && <span className="font-mono text-[9px] font-bold text-foreground">{tr.number}</span>}
            </div>
          )
        })}
      </div>
    </Panel>
  )
}

const LOG_COLOR: Record<string, string> = {
  info:  "text-muted-foreground",
  warn:  "text-chart-4",
  error: "text-destructive",
  route: "text-primary",
}

export function EventLog({ snap }: { snap: SimSnapshot }) {
  const ref = useRef<HTMLDivElement>(null)
  const lastCount = useRef(0)
  useEffect(() => {
    if (snap.log.length !== lastCount.current) {
      lastCount.current = snap.log.length
      if (ref.current) ref.current.scrollTop = 0
    }
  }, [snap.log.length])

  return (
    <Panel title="Event Log" icon={<ScrollText className="h-3.5 w-3.5" />} className="min-h-0 flex-1">
      <div ref={ref} className="flex flex-col gap-0.5 font-mono text-[9px] leading-relaxed">
        {snap.log.map((e, i) => (
          <div key={i} className="flex gap-2">
            <span className="shrink-0 tabular-nums text-muted-foreground/60">{e.t}</span>
            <span className={LOG_COLOR[e.level] ?? "text-foreground"}>{e.msg}</span>
          </div>
        ))}
      </div>
    </Panel>
  )
}
