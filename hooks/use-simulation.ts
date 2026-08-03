"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Engine, type AudioEvent } from "@/lib/sim/engine"
import { CanvasRenderer, type Selection } from "@/lib/render/renderer"
import type { TrainType } from "@/lib/sim/types"
import { AudioManager } from "@/lib/audio/audio-manager"

export interface SimSnapshot {
  clock: string
  paused: boolean
  speedMul: number
  night: boolean
  autoMode: boolean
  overrideMode: boolean
  muted: boolean
  volume: number
  trains: {
    id: string
    number: string
    type: TrainType
    status: string
    speed: number
    platform: number
    held: boolean
    emergency: boolean
    dwell: number
    totalDwell: number
    through: boolean
    dir: "LEFT" | "RIGHT"
    stabled: boolean
    yardSiding: string | null
  }[]
  platforms: { index: number; status: string; closed: boolean; isMain: boolean }[]
  yardSidings: { id: string; label: string; blockId: string; section: string; purpose: string; occupied: boolean }[]
  signals: { id: string; aspect: string; kind: string }[]
  points: { id: string; state: string; moving: boolean; locked: string | null }[]
  activeRoutes: string[]
  log: { t: string; msg: string; level: string }[]
  stats: {
    total: number
    running: number
    cleared: number
    conflicts: number
    activeRoutes: number
    occupiedBlocks: number
    through: number
    stabled: number
  }
  zoom: number
}

export function useSimulation() {
  const engineRef = useRef<Engine | null>(null)
  const rendererRef = useRef<CanvasRenderer | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const audioRef = useRef<AudioManager | null>(null)
  const rafRef = useRef<number>(0)
  const lastRef = useRef<number>(0)
  const clearedRef = useRef(0)
  const conflictsRef = useRef(0)
  const lastLogLenRef = useRef(0)
  const lastAudioLenRef = useRef(0)

  const [snapshot, setSnapshot] = useState<SimSnapshot | null>(null)
  const [selected, setSelected] = useState<Selection | null>(null)
  const hoverRef = useRef<Selection | null>(null)

  if (!engineRef.current) engineRef.current = new Engine()
  if (!audioRef.current) audioRef.current = new AudioManager()

  const buildSnapshot = useCallback((): SimSnapshot => {
    const eng = engineRef.current!
    const renderer = rendererRef.current
    const occupiedBlocks = Object.values(eng.occupancy).filter((v) => v.length > 0).length
    return {
      clock: eng.clockString(),
      paused: eng.paused,
      speedMul: eng.speedMul,
      night: eng.night,
      autoMode: eng.autoMode,
      overrideMode: eng.overrideMode,
      muted: audioRef.current?.muted ?? false,
      volume: audioRef.current?.volume ?? 0,
      trains: eng.trains.map((t) => ({
        id: t.id,
        number: t.number,
        type: t.type,
        status: t.status,
        speed: t.speed,
        platform: t.targetPlatform,
        held: t.held,
        emergency: t.emergency,
        dwell: Math.max(0, t.dwellRemaining),
        totalDwell: t.totalDwell,
        through: t.targetPlatform === 0 && !t.yardSiding,
        dir: t.spawnDir,
        stabled: t.status === "STABLED",
        yardSiding: t.yardSiding,
      })),
      platforms: eng.layout.platforms.map((p) => ({
        index: p.index,
        status: eng.platformStatus(p.index),
        closed: eng.closedPlatforms.has(p.index),
        isMain: p.isMain,
      })),
      yardSidings: (eng.layout.yardSidings ?? []).map((s) => ({
        id: s.id,
        label: s.label,
        blockId: s.blockId,
        section: s.section,
        purpose: s.purpose,
        occupied: (eng.occupancy[s.blockId] || []).length > 0,
      })),
      signals: Object.values(eng.layout.signals).map((s) => ({
        id: s.id,
        aspect: eng.signalAspect[s.id],
        kind: s.kind,
      })),
      points: Object.entries(eng.points).map(([id, p]) => ({
        id,
        state: p.state,
        moving: p.moving,
        locked: p.lockedBy,
      })),
      activeRoutes: Array.from(eng.activeRoutes.keys()),
      log: eng.log.slice(-100).reverse(),
      stats: {
        total: eng.trains.length,
        running: eng.trains.filter((t) => t.speed > 1).length,
        cleared: clearedRef.current,
        conflicts: conflictsRef.current,
        activeRoutes: eng.activeRoutes.size,
        occupiedBlocks,
        through: eng.trains.filter((t) => t.targetPlatform === 0 && !t.yardSiding).length,
        stabled: eng.trains.filter((t) => t.status === "STABLED").length,
      },
      zoom: renderer?.zoom ?? 1,
    }
  }, [])

  const processAudioEvents = useCallback(() => {
    const eng = engineRef.current!
    const audio = audioRef.current
    if (!audio) return
    const events = eng.audioEvents
    if (events.length <= lastAudioLenRef.current) return
    const newEvents: AudioEvent[] = events.slice(lastAudioLenRef.current)
    lastAudioLenRef.current = events.length
    for (const ev of newEvents) audio.play(ev.trainId, ev.kind)
  }, [])

  useEffect(() => {
    const loop = (now: number) => {
      const eng = engineRef.current!
      if (!lastRef.current) lastRef.current = now
      const dt = (now - lastRef.current) / 1000
      lastRef.current = now

      eng.update(dt)

      const newEntries = eng.log.slice(lastLogLenRef.current)
      lastLogLenRef.current = eng.log.length
      for (const e of newEntries) {
        if (e.msg.includes("cleared the section")) clearedRef.current += 1
        if (e.level === "error" && e.msg.includes("REFUSAL")) conflictsRef.current += 1
      }

      processAudioEvents()

      if (rendererRef.current) {
        rendererRef.current.render(selected, hoverRef.current, Math.min(0.05, dt))
      }
      setSnapshot(buildSnapshot())
      rafRef.current = requestAnimationFrame(loop)
    }
    rafRef.current = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(rafRef.current)
  }, [buildSnapshot, selected, processAudioEvents])

  const attachCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
    canvasRef.current = canvas
    if (canvas && engineRef.current) {
      rendererRef.current = new CanvasRenderer(canvas, engineRef.current)
      rendererRef.current.resize()
      // Run track-graph validation once on mount
      rendererRef.current.runValidation()
    }
  }, [])

  useEffect(() => {
    const onResize = () => rendererRef.current?.resize()
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [])

  const handlePointer = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>, mode: "click" | "move") => {
      const r = rendererRef.current
      const canvas = canvasRef.current
      if (!r || !canvas) return
      audioRef.current?.unlock().catch(() => {})
      const rect = canvas.getBoundingClientRect()
      const sx = e.clientX - rect.left
      const sy = e.clientY - rect.top
      const hit = r.pick(sx, sy)
      if (mode === "move") {
        hoverRef.current = hit
        // cursor is managed by renderer's pointermove handler
      } else {
        if (hit) {
          // Clicked on something — cancel any pan that started on pointerdown
          r.cancelPan()
          setSelected(hit)
        }
        // If no hit, pan continues (started in renderer's pointerdown)
      }
    },
    [],
  )

  const eng = engineRef.current
  const actions = {
    togglePause: () => { eng.paused = !eng.paused },
    setSpeed: (m: number) => { eng.speedMul = m },
    toggleNight: () => { eng.night = !eng.night },
    toggleAuto: () => {
      eng.autoMode = !eng.autoMode
      eng.addLog(`Auto-route mode ${eng.autoMode ? "ENABLED" : "DISABLED"}`, "warn")
    },
    toggleOverride: () => {
      eng.overrideMode = !eng.overrideMode
      eng.addLog(`Override mode ${eng.overrideMode ? "ENABLED — interlocking bypassed" : "disabled"}`, eng.overrideMode ? "error" : "info")
    },
    spawn: (type: TrainType, platform: number, dir: "LEFT" | "RIGHT" = "LEFT") => eng.spawnTrain(type, platform, dir),
    setRoute: (id: string) => eng.setRoute(id, undefined, eng.overrideMode),
    cancelRoute: (id: string) => eng.cancelRoute(id),
    throwPoint: (id: string) => eng.throwPoint(id),
    setPlatformClosed: (k: number, c: boolean) => eng.setPlatformClosed(k, c),
    holdTrain: (id: string, h: boolean) => eng.holdTrain(id, h),
    emergencyStop: (id: string, on: boolean) => eng.emergencyStop(id, on),
    removeTrain: (id: string) => eng.removeTrain(id),
    resetView: () => rendererRef.current?.resetView(),
    reset: () => {
      eng.reset()
      clearedRef.current = 0
      conflictsRef.current = 0
      lastLogLenRef.current = 0
      lastAudioLenRef.current = 0
      audioRef.current?.stopAll()
    },
    toggleMute: () => {
      const am = audioRef.current
      if (!am) return
      am.setMuted(!am.muted)
    },
    setVolume: (v: number) => {
      const am = audioRef.current
      if (!am) return
      am.setVolume(v)
    },
    unlockAudio: async () => { await audioRef.current?.unlock() },
    zoomIn: () => {
      const r = rendererRef.current
      if (!r) return
      r.zoom = Math.min(8, r.zoom * 1.2)
    },
    zoomOut: () => {
      const r = rendererRef.current
      if (!r) return
      r.zoom = Math.max(0.25, r.zoom / 1.2)
    },
  }

  return { engine: eng, snapshot, selected, setSelected, attachCanvas, handlePointer, actions }
}
