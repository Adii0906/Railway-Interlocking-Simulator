// Audio manager for train horn effects.
// Plays the horn once on arrival (with smooth fade-out as the train stops)
// and once just before departure. Supports mute + volume control.

export type HornKind = "HORN_ARRIVE" | "HORN_DEPART"

export interface AudioSettings {
  muted: boolean
  volume: number // 0..1
}

interface ActivePlayback {
  trainId: string
  kind: HornKind
  startedAt: number
  gain: GainNode
  source: AudioBufferSourceNode
  fadeOut?: { startAt: number; duration: number; startGain: number }
}

interface QueuedHornEvent {
  trainId: string
  kind: HornKind
  at: number
}

const HORN_SRC =
  "/sounds/WAP-7 Shrill Horn  The Sound of Indian Railways.mp3"

const ARRIVE_DWELL_MS = 350 // head of the horn before fade begins
const ARRIVE_FADE_MS = 2800 // fade-out duration as the train pulls up & stops
const DEPART_PLAY_MS = 1800 // duration for the departure blast

export class AudioManager {
  ctx: AudioContext | null = null
  buf: AudioBuffer | null = null
  ready = false
  loading = false
  error: string | null = null

  private playbacks: ActivePlayback[] = []
  private pendingEvents: QueuedHornEvent[] = []
  private settings: AudioSettings = { muted: false, volume: 0.7 }
  private masterGain: GainNode | null = null
  private firedKeys: Set<string> = new Set()

  get muted(): boolean {
    return this.settings.muted
  }
  get volume(): number {
    return this.settings.volume
  }

  setMuted(muted: boolean) {
    this.settings.muted = muted
    this.applyMaster()
  }

  setVolume(v: number) {
    this.settings.volume = Math.max(0, Math.min(1, v))
    this.applyMaster()
  }

  private applyMaster() {
    if (!this.masterGain) return
    const target = this.settings.muted ? 0 : this.settings.volume
    const now = this.ctx?.currentTime ?? 0
    this.masterGain.gain.cancelScheduledValues(now)
    this.masterGain.gain.setTargetAtTime(target, now, 0.02)
  }

  async load(): Promise<void> {
    if (this.ready || this.loading) return
    this.loading = true
    try {
      const AC =
        (window.AudioContext as typeof AudioContext) ||
        ((window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext as typeof AudioContext)
      this.ctx = new AC()
      this.masterGain = this.ctx.createGain()
      this.masterGain.gain.value = this.settings.muted
        ? 0
        : this.settings.volume
      this.masterGain.connect(this.ctx.destination)

      const res = await fetch(encodeURI(HORN_SRC))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const arr = await res.arrayBuffer()
      this.buf = await this.ctx.decodeAudioData(arr.slice(0))
      this.ready = true
      this.flushPending()
    } catch (err) {
      this.error = (err as Error).message
    } finally {
      this.loading = false
    }
  }

  // Must be called on first user gesture to unlock WebAudio on some browsers.
  async unlock(): Promise<void> {
    await this.load()
    if (this.ctx && this.ctx.state === "suspended") {
      try {
        await this.ctx.resume()
      } catch {
        // ignore
      }
    }
    this.flushPending()
  }

  // Fire a horn event. Calls are deduplicated by `${trainId}:${kind}` within
  // a short window, because the simulation loop polls audioEvents every frame.
  play(trainId: string, kind: HornKind) {
    if (!this.ready || !this.ctx || !this.buf || !this.masterGain) {
      this.pendingEvents.push({ kind, trainId, at: Date.now() })
      if (!this.loading) {
        this.load().catch(() => {})
      }
      return
    }

    const key = `${trainId}:${kind}`
    if (this.firedKeys.has(key)) return
    this.firedKeys.add(key)
    // allow repeat of the same event for the same train only after 20s
    setTimeout(() => this.firedKeys.delete(key), 20000)

    const now = this.ctx.currentTime
    const source = this.ctx.createBufferSource()
    source.buffer = this.buf

    const gain = this.ctx.createGain()
    gain.gain.value = 0
    source.connect(gain)
    gain.connect(this.masterGain)

    const playback: ActivePlayback = {
      trainId,
      kind,
      startedAt: now,
      gain,
      source,
    }

    try {
      source.start(now)
    } catch {
      return
    }

    if (kind === "HORN_ARRIVE") {
      // attack -> dwell -> smooth fade-out
      gain.gain.setValueAtTime(0, now)
      gain.gain.linearRampToValueAtTime(0.9, now + 0.08)
      gain.gain.setValueAtTime(0.9, now + ARRIVE_DWELL_MS / 1000)
      const fadeStart = now + ARRIVE_DWELL_MS / 1000
      const fadeEnd = fadeStart + ARRIVE_FADE_MS / 1000
      gain.gain.linearRampToValueAtTime(0.0001, fadeEnd)
      playback.fadeOut = {
        startAt: fadeStart,
        duration: ARRIVE_FADE_MS / 1000,
        startGain: 0.9,
      }
      const totalMs = ARRIVE_DWELL_MS + ARRIVE_FADE_MS + 50
      source.stop(now + totalMs / 1000)
    } else {
      // sharp attack, hold briefly, quick taper off
      gain.gain.setValueAtTime(0, now)
      gain.gain.linearRampToValueAtTime(1.0, now + 0.05)
      const holdEnd = now + DEPART_PLAY_MS / 1000
      gain.gain.setValueAtTime(1.0, holdEnd)
      gain.gain.linearRampToValueAtTime(0.0001, holdEnd + 0.35)
      source.stop(holdEnd + 0.4)
    }

    this.playbacks.push(playback)

    const cleanup = () => {
      try {
        source.stop()
      } catch {
        // ignore
      }
      try {
        gain.disconnect()
      } catch {
        // ignore
      }
      const idx = this.playbacks.indexOf(playback)
      if (idx >= 0) this.playbacks.splice(idx, 1)
    }
    source.onended = cleanup
    // hard safety in case onended misfires
    setTimeout(cleanup, kind === "HORN_ARRIVE" ? ARRIVE_DWELL_MS + ARRIVE_FADE_MS + 500 : DEPART_PLAY_MS + 900)
  }

  private flushPending() {
    const queued = this.pendingEvents.splice(0)
    for (const ev of queued) {
      this.play(ev.trainId, ev.kind)
    }
  }

  stopAll() {
    for (const pb of this.playbacks.slice()) {
      try {
        pb.source.stop()
      } catch {
        // ignore
      }
    }
    this.playbacks = []
  }
}
