"use client"

import { useCallback } from "react"
import { useSimulation } from "@/hooks/use-simulation"
import { CommandBar } from "@/components/command-bar"
import { DispatcherPanel } from "@/components/dispatcher-panel"
import { InspectorPanel } from "@/components/inspector-panel"
import { TrainRoster, PlatformBoard, EventLog } from "@/components/status-panels"

export default function Page() {
  const { snapshot, selected, setSelected, attachCanvas, handlePointer, actions } = useSimulation()

  const onSelectId = useCallback(
    (kind: "signal" | "point" | "train" | "platform", id: string) => setSelected({ kind, id }),
    [setSelected],
  )

  if (!snapshot) {
    return (
      <main className="flex h-dvh items-center justify-center bg-background text-muted-foreground">
        <span className="font-mono text-sm">Initialising interlocking…</span>
      </main>
    )
  }

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <CommandBar snap={snapshot} actions={actions} />

      <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 lg:flex-row">
        {/* Left: dispatcher controls */}
        <aside className="order-2 flex w-full min-h-0 shrink-0 flex-col lg:order-1 lg:w-[290px]">
          <DispatcherPanel snap={snapshot} actions={actions} onSelect={onSelectId} />
        </aside>

        {/* Center: track mimic */}
        <section className="order-1 flex min-h-[320px] flex-1 flex-col overflow-hidden rounded-md border border-border bg-[#0a0e14] lg:order-2">
          <canvas
            ref={attachCanvas}
            className="h-full w-full touch-none"
            onPointerDown={(e) => handlePointer(e, "click")}
            onPointerMove={(e) => handlePointer(e, "move")}
          />
        </section>

        {/* Right: inspector + status */}
        <aside className="order-3 flex w-full min-h-0 shrink-0 flex-col gap-2 lg:w-[300px]">
          <InspectorPanel snap={snapshot} selected={selected} actions={actions} />
          <TrainRoster snap={snapshot} selected={selected} onSelect={(id) => onSelectId("train", id)} />
          <PlatformBoard snap={snapshot} onSelect={(id) => onSelectId("platform", id)} />
          <EventLog snap={snapshot} />
        </aside>
      </div>
    </main>
  )
}
