/** Horn per locomotive class. The WAP-4 has no recording of its own yet, so it uses the WAP-7 clip at a lower pitch. */
const HORNS: Record<string, { url: string; rate: number }> = {
  WAP7: { url: "/sounds/wap7-horn.mp3", rate: 1 },
  WAP4: { url: "/sounds/wap7-horn.mp3", rate: 0.82 },
}
const MAX_SECONDS = 8
const FADE_SECONDS = 1.5
const VOLUME = 0.6

/** Plays recorded locomotive horns. */
export class AudioManager {
  muted = false
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private clips = new Map<string, AudioBuffer>()
  private playing = new Set<AudioBufferSourceNode>()

  /** Browsers allow sound only after a user gesture, so call this from a click. */
  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext()
      this.master = this.ctx.createGain()
      this.master.connect(this.ctx.destination)
      for (const url of new Set(Object.values(HORNS).map((h) => h.url))) void this.load(this.ctx, url)
    }
    if (this.ctx.state === "suspended") void this.ctx.resume()
  }

  private async load(ctx: AudioContext, url: string) {
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      this.clips.set(url, await ctx.decodeAudioData(await res.arrayBuffer()))
    } catch (err) {
      console.warn("Horn sound could not be loaded:", err)
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted
    if (muted) this.stop()
  }

  playHorn(loco: string) {
    const horn = HORNS[loco]
    const clip = horn && this.clips.get(horn.url)
    if (this.muted || !this.ctx || !this.master || !clip) return
    const now = this.ctx.currentTime
    const length = Math.min(MAX_SECONDS, clip.duration / horn.rate)
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(VOLUME, now)
    gain.gain.setValueAtTime(VOLUME, now + Math.max(0, length - FADE_SECONDS))
    gain.gain.linearRampToValueAtTime(0, now + length)
    const source = this.ctx.createBufferSource()
    source.buffer = clip
    source.playbackRate.value = horn.rate
    source.connect(gain).connect(this.master)
    source.onended = () => { this.playing.delete(source) }
    source.start(now)
    source.stop(now + length)
    this.playing.add(source)
  }

  stop() {
    for (const source of this.playing) source.stop()
    this.playing.clear()
  }
}
