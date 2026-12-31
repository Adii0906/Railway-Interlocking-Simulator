"use client"

import { useCallback, useEffect, useState } from "react"
import { Heart, Star } from "lucide-react"
import { cn } from "@/lib/utils"

const REPO = "Adii0906/Railway-Interlocking-Simulator"
const REFRESH_MS = 60_000

const STYLE = "group inline-flex min-h-7 items-center gap-1.5 rounded-md border border-input bg-secondary px-2 text-xs font-medium transition-[border-color,transform] hover:border-muted-foreground active:scale-95 motion-reduce:transition-none max-lg:min-h-10 max-lg:px-3"
const ICON = "size-3.5 transition-transform group-hover:scale-115 motion-reduce:transition-none"

const format = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })

/** Load now, on return to the tab, and once a minute while the tab is visible. */
function useRefresh(load: () => void) {
  useEffect(() => {
    const visible = () => { if (document.visibilityState === "visible") load() }
    load()
    document.addEventListener("visibilitychange", visible)
    const timer = setInterval(visible, REFRESH_MS)
    return () => {
      document.removeEventListener("visibilitychange", visible)
      clearInterval(timer)
    }
  }, [load])
}

export function SocialButtons() {
  return (
    <div className="flex items-center gap-1.5">
      <LikeButton />
      <StarLink />
    </div>
  )
}

function LikeButton() {
  const [likes, setLikes] = useState<{ count: number; liked: boolean } | null>(null)
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle")

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/likes", { cache: "no-store" })
      setLikes(res.ok ? await res.json() : null)
    } catch {
      setLikes(null)
    }
  }, [])
  useRefresh(load)

  const like = async () => {
    if (!likes || likes.liked || state === "sending") return
    setState("sending")
    try {
      const res = await fetch("/api/likes", { method: "POST" })
      if (!res.ok) throw new Error()
      setLikes(await res.json())
      setState("idle")
    } catch {
      setState("failed")
    }
  }

  const liked = likes?.liked ?? false
  const hint = !likes ? "Likes are unavailable right now"
    : state === "failed" ? "Your like was not saved. Try again."
      : liked ? "You liked this simulator" : "Like this simulator"
  return (
    <button type="button" disabled={!likes} aria-pressed={liked} title={hint} onClick={like}
      aria-label={likes ? `${hint}. ${likes.count} ${likes.count === 1 ? "like" : "likes"}` : hint}
      className={cn(STYLE, "disabled:cursor-not-allowed disabled:opacity-45", state === "failed" && "border-destructive", liked && "cursor-default!")}>
      <Heart aria-hidden className={cn(ICON, liked && "animate-in zoom-in-50 fill-[#ff4d5e] text-[#ff4d5e] duration-300 motion-reduce:animate-none")} key={String(liked)} />
      {likes && <span className="tabular-nums">{format.format(likes.count)}</span>}
    </button>
  )
}

function StarLink() {
  const [stars, setStars] = useState<number | null>(null)

  // Asked from the browser so GitHub's hourly limit applies per visitor, not to the whole site.
  const load = useCallback(async () => {
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}`)
      const repo = res.ok ? await res.json() : null
      if (typeof repo?.stargazers_count === "number") setStars(repo.stargazers_count)
    } catch {
      // Keep the last count GitHub gave; show none if it never answered.
    }
  }, [])
  useRefresh(load)

  return (
    <a href={`https://github.com/${REPO}`} target="_blank" rel="noopener noreferrer" className={STYLE} title="Star on GitHub"
      aria-label={`Star on GitHub${stars === null ? "" : `. ${stars} ${stars === 1 ? "star" : "stars"}`} (opens in a new tab)`}>
      <Star aria-hidden className={cn(ICON, "text-route group-hover:fill-current")} />
      {stars === null ? "Star" : <span className="tabular-nums">{format.format(stars)}</span>}
    </a>
  )
}
