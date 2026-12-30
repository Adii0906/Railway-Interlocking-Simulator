import { X } from "lucide-react"
import { COLOR } from "@/lib/render/renderer"
import { cn } from "@/lib/utils"

export function Intro({ onClose, className }: { onClose: () => void; className?: string }) {
  return (
    <section className={cn("border bg-card px-3 py-2 text-xs leading-snug", className)}>
      <div className="mb-1 flex items-start justify-between gap-3">
        <h2 className="text-[13px] font-semibold">What interlocking does</h2>
        <button type="button" aria-label="Close guide" onClick={onClose} className="-m-1 p-1 text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
      </div>
      <p>A signal may clear only when the track ahead is empty, the points are set and locked, and no conflicting route is set. Unsafe requests are refused, with the reason.</p>
      <p className="mt-1 text-muted-foreground">Demonstration only, not certified equipment.</p>
    </section>
  )
}

export function FirstSteps({ className }: { className?: string }) {
  return (
    <section className={cn("border bg-card px-3 py-2 text-xs leading-snug", className)}>
      <h2 className="mb-1 text-[13px] font-semibold">Try it</h2>
      <ol className="list-decimal space-y-0.5 pl-4">
        <li>Press <b>Start</b>. WAP7-1 approaches from the West.</li>
        <li>Click signal <b>S1</b>, then <b>PF2 Up Main</b>.</li>
        <li>Press <b>Request route</b> and watch S1 clear.</li>
        <li>Choose S1 to PF1: refused, WAP4-1 is standing there.</li>
      </ol>
    </section>
  )
}

function Line({ color, dash, width = 5 }: { color: string; dash?: string; width?: number }) {
  return <line x1="0" y1="8" x2="34" y2="8" stroke={color} strokeWidth={width} strokeDasharray={dash} />
}

function Lamp({ color }: { color: string }) {
  return <><path d="M4 16V8h6" stroke={COLOR.text} strokeWidth="1.5" fill="none" /><circle cx="16" cy="8" r="5" fill={color} /></>
}

const ITEMS: [string, React.ReactNode][] = [
  ["Track clear", <Line key="a" color={COLOR.track} />],
  ["Signal: stop", <Lamp key="b" color={COLOR.red} />],
  ["Route locked", <Line key="c" color={COLOR.route} />],
  ["Signal: caution", <Lamp key="d" color={COLOR.yellow} />],
  ["Track occupied", <Line key="e" color={COLOR.occupied} />],
  ["Signal: proceed", <Lamp key="f" color={COLOR.green} />],
  ["Overlap held", <Line key="g" color={COLOR.route} dash="3 4" width={3} />],
  ["Section joint", <g key="h"><Line color={COLOR.track} /><line x1="17" y1="1" x2="17" y2="15" stroke={COLOR.text} strokeWidth="1.5" /></g>],
  ["Route you are planning", <Line key="i" color={COLOR.preview} dash="7 4" width={3} />],
  ["Point set for the joined leg", <g key="j" stroke={COLOR.track} strokeWidth="4" fill="none"><path d="M0 12H34" /><path d="M20 6L30 1" /></g>],
  ["Planned route blocked", <Line key="k" color={COLOR.blocked} dash="7 4" width={3} />],
  ["Point locked, Normal", <g key="l"><rect x="1" y="1" width="32" height="14" fill="none" stroke={COLOR.route} /><text x="17" y="12" textAnchor="middle" fontSize="10" fontFamily="monospace" fill={COLOR.route}>P1 N</text></g>],
]

export function Legend({ className }: { className?: string }) {
  return (
    <section aria-label="Legend" className={cn("grid grid-cols-2 gap-x-4 gap-y-1 border bg-card p-2.5 text-[11px]", className)}>
      {ITEMS.map(([label, icon]) => (
        <div key={label} className="flex items-center gap-2">
          <svg width="34" height="16" viewBox="0 0 34 16" className="shrink-0" aria-hidden>{icon}</svg>{label}
        </div>
      ))}
    </section>
  )
}
