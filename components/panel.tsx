import type React from "react"
import { cn } from "@/lib/utils"

export function Panel({
  title,
  icon,
  children,
  className,
  right,
}: {
  title: string
  icon?: React.ReactNode
  children: React.ReactNode
  className?: string
  right?: React.ReactNode
}) {
  return (
    <section
      className={cn(
        "flex flex-col rounded-md border border-border bg-card/70 backdrop-blur-sm overflow-hidden",
        className,
      )}
    >
      <header className="flex items-center justify-between gap-2 border-b border-border bg-secondary/50 px-3 py-2">
        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
          {icon}
          {title}
        </div>
        {right}
      </header>
      <div className="flex-1 overflow-auto p-3">{children}</div>
    </section>
  )
}

export function CtrlButton({
  children,
  onClick,
  active,
  variant = "default",
  disabled,
  className,
  title,
}: {
  children: React.ReactNode
  onClick?: () => void
  active?: boolean
  variant?: "default" | "danger" | "accent" | "success"
  disabled?: boolean
  className?: string
  title?: string
}) {
  const variants: Record<string, string> = {
    default: active
      ? "bg-primary text-primary-foreground border-primary"
      : "bg-secondary/60 text-foreground border-border hover:bg-secondary",
    accent: active
      ? "bg-accent text-accent-foreground border-accent"
      : "bg-secondary/60 text-foreground border-border hover:border-accent/60",
    danger: active
      ? "bg-destructive text-white border-destructive"
      : "bg-secondary/60 text-destructive border-destructive/40 hover:bg-destructive/15",
    success: active
      ? "bg-chart-3 text-background border-chart-3"
      : "bg-secondary/60 text-foreground border-border hover:border-chart-3/60",
  }
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex items-center justify-center gap-1.5 rounded border px-2.5 py-1.5 text-[11px] font-medium uppercase tracking-wide transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        variants[variant],
        className,
      )}
    >
      {children}
    </button>
  )
}
