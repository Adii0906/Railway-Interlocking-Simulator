"use client"

import { useEffect, useRef } from "react"
import { List, LayoutGrid, ScrollText, ArrowLeft, ArrowRight } from "lucide-react"
import { Panel } from "./panel"
import type { SimSnapshot } from "@/hooks/use-simulation"
import type { Selection } from "@/lib/render/renderer"

const STATUS_COLOR: Record<string, string> = {
  EMPTY: "text-muted-foreground",
  ARRIVING: "text-primary",
  BOARDING: "text-chart-4",
  READY: "text-chart-3",
  DEPARTING: "text-chart-3",
  OCCUPIED: "text-accent",
  CLOSED: "text-destructive",
}

const TYPE_BADGE: Record<string, string> = {
  PASSENGER: "bg-primary/20 text-primary",
  EXPRESS: "bg-accent/20 text-accent",
  FREIGHT: "bg-chart-4/20 text-chart-4",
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
  const roster = snap.trains
  return (
    <Panel title="Train Roster" icon={<List className="h-3.5 w-3.5" />} className="min-h-0 flex-1">
      {roster.length === 0 ? (
        <p className="py-4 text-center text-[11px] text-muted-foreground">No trains in section.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {roster.map((t) => {
            const sel = selected?.kind === "train" && selected.id === t.id
            const kmh = Math.round(t.speed * 0.9)
            return (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onSelect(t.id)}
                  className={`flex w-full items-center gap-2 rounded border px-2 py-1.5 text-left transition-colors ${
                    sel ? "border-primary bg-primary/10" : "border-border bg-background/40 hover:border-primary/40"
                  }`}
                >
                  <span className={`rounded px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide ${TYPE_BADGE[t.type]}`}>
                    {t.type.slice(0, 3)}
                  </span>
                  <span className="font-mono text-xs font-bold text-foreground">{t.number}</span>
                  {t.through ? (
                    <span className="rounded bg-chart-3/15 px-1.5 py-0.5 text-[8px] font-bold uppercase text-chart-3">THRU</span>
                  ) : (
                    <span className="flex items-center gap-0.5 rounded px-1 text-[8px] font-semibold text-muted-foreground">
                      {t.dir === "LEFT" ? <ArrowRight className="h-2.5 w-2.5" /> : <ArrowLeft className="h-2.5 w-2.5" />}
                    </span>
                  )}
                  <span className="ml-auto flex items-center gap-2">
                    {t.held && <span className="text-[9px] font-bold uppercase text-chart-4">HELD</span>}
                    {t.emergency && <span className="text-[9px] font-bold uppercase text-destructive">STOP</span>}
                    <span className="w-8 text-right font-mono text-[11px] tabular-nums text-muted-foreground">{kmh}</span>
                    <span className="text-[9px] uppercase text-muted-foreground">km/h</span>
                    <span className="w-8 text-right text-[10px] font-semibold text-accent">
                      {t.through ? "—" : `P${t.platform}`}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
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
      <div className="grid grid-cols-2 gap-1.5">
        {snap.platforms.map((p) => {
          const tr = snap.trains.find((t) => t.platform === p.index && !t.through)
          return (
            <button
              key={p.index}
              type="button"
              onClick={() => onSelect(`P${p.index}`)}
              className="flex flex-col gap-0.5 rounded border border-border bg-background/40 px-2 py-1.5 text-left transition-colors hover:border-primary/40"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold text-foreground">
                  PF {p.index}
                  {p.isMain && <span className="ml-1 text-[8px] text-accent">MAIN</span>}
                </span>
                <span className={`text-[9px] font-bold uppercase ${STATUS_COLOR[p.status]}`}>{p.status}</span>
              </div>
              <span className="truncate font-mono text-[10px] text-muted-foreground">
                {tr ? `${tr.number} · ${tr.type.slice(0, 4)}` : "—"}
              </span>
            </button>
          )
        })}
      </div>
    </Panel>
  )
}

const LOG_COLOR: Record<string, string> = {
  info: "text-muted-foreground",
  warn: "text-chart-4",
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
      <div ref={ref} className="flex flex-col gap-0.5 font-mono text-[10px] leading-relaxed">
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
