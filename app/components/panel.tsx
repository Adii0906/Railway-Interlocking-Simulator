import type React from "react"
import { cn } from "@/lib/utils"

export function Panel({ title, right, children, className }: {
  title: string
  right?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={cn("flex min-h-0 min-w-0 flex-col bg-card", className)}>
      <header className="flex h-9 shrink-0 items-center justify-between gap-2 border-b px-3">
        <h2 className="text-[13px] font-semibold">{title}</h2>
        {right}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">{children}</div>
    </section>
  )
}

export function Btn({ children, variant = "plain", active, className, ...props }: {
  variant?: "plain" | "primary" | "danger"
  active?: boolean
} & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "inline-flex min-h-7 items-center justify-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-45 max-lg:min-h-10",
        variant === "primary" ? "border-primary bg-primary text-primary-foreground hover:bg-primary/85"
          : variant === "danger" ? "border-destructive/60 text-destructive hover:bg-destructive/15"
            : active ? "border-foreground bg-foreground text-background"
              : "border-input bg-secondary hover:border-muted-foreground",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

export function Select({ label, className, children, ...props }: { label: string } & React.ComponentProps<"select">) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1 text-xs text-muted-foreground", className)}>
      {label}
      <select className="h-8 w-full min-w-0 rounded-md border border-input bg-secondary px-2 text-[13px] text-foreground disabled:opacity-45 max-lg:h-10" {...props}>
        {children}
      </select>
    </label>
  )
}

export const ASPECT: Record<string, { name: string; dot: string }> = {
  RED: { name: "Danger", dot: "bg-[#ff3b30]" },
  YELLOW: { name: "Caution", dot: "bg-[#ffcc00]" },
  DOUBLE_YELLOW: { name: "Attention", dot: "bg-[#ffcc00]" },
  GREEN: { name: "Proceed", dot: "bg-[#2bd96b]" },
}

export function AspectDot({ aspect }: { aspect: string }) {
  const dot = <span className={cn("size-2.5 rounded-full", ASPECT[aspect].dot)} />
  return <span className="inline-flex gap-0.5">{dot}{aspect === "DOUBLE_YELLOW" && dot}</span>
}
