import assert from "node:assert/strict"
import { Engine, STEP } from "../lib/sim/engine"
import { exitNode } from "../lib/sim/layout"
import type { Train } from "../lib/sim/train"

export function engine(empty = false): Engine {
  const e = new Engine()
  if (empty) for (const t of [...e.trains]) e.removeTrain(t.id)
  e.start()
  return e
}
export const run = (e: Engine, seconds: number) => { for (let i = 0; i < seconds / STEP; i++) e.step() }
export function runUntil(e: Engine, what: string, done: () => boolean, limit = 1500) {
  for (let t = 0; t < limit; t += STEP) {
    if (done()) return
    e.step()
  }
  assert.fail(`Timed out waiting: ${what}`)
}
export const aspect = (e: Engine, s: string) => e.interlocking.aspects[s]
export const train = (e: Engine, id: string) => e.trains.find((t) => t.id === id)!
export const reasons = (r: { blockers: { message: string }[] }) => r.blockers.map((b) => b.message).join(" ")

export function assertSafe(e: Engine) {
  const owner = new Map<string, Train>()
  for (const t of e.trains) {
    for (const s of e.sectionsUnder(t)) {
      assert.ok(!owner.has(s), `${t.id} and ${owner.get(s)?.id} are both in ${s} at ${e.clock()}`)
      owner.set(s, t)
    }
    // Consecutive segments under a train must join, whichever way it went.
    for (let i = 1; i < t.trail.length; i++) {
      const joint = exitNode(e.layout, t.trail[i - 1], t.dir)
      const next = e.layout.segments[t.trail[i]]
      assert.equal(t.dir === "UP" ? next.from : next.to, joint)
    }
  }
  for (const p of e.pointsUnderTrains()) assert.ok(!e.interlocking.points[p].moving, `${p} moved under a train`)
}
