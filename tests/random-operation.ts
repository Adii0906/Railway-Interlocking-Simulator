import test from "node:test"
import { STEP } from "../lib/sim/engine"
import { assertSafe, engine } from "./helpers"

export function randomOperation(from: number, to: number) {
  for (let seed = from; seed <= to; seed++) test(`14b. random operator actions never produce an unsafe state (seed ${seed})`, () => {
    let n = seed * 7919
    const rnd = (k: number) => { n = (n * 1103515245 + 12345) & 0x7fffffff; return (n >> 8) % k }
    const e = engine()
    e.autoRouting = seed % 3 === 0
    const routes = Object.keys(e.layout.routes)
    const points = Object.keys(e.layout.points)
    for (let i = 0; i < 2400 / STEP; i++) {
      if (i % 60 === 0) {
        const t = e.trains[rnd(Math.max(1, e.trains.length))]
        switch (rnd(9)) {
          case 0: case 1: case 2: e.setRoute(routes[rnd(routes.length)]); break
          case 3: e.operatePoint(points[rnd(points.length)]); break
          case 4: { const a = [...e.interlocking.active.keys()]; if (a.length) e.cancelRoute(a[rnd(a.length)]); break }
          case 5: if (t) e.emergencyStop(t.id, rnd(3) === 0); break
          case 6: if (t) e.holdTrain(t.id, rnd(3) === 0); break
          case 7: if (t) { const d = e.destinationsFor(t); if (d.length) e.assignDestination(t.id, d[rnd(d.length)]) } break
          case 8: if (e.pending.length < 3) { const dir = rnd(2) ? "UP" : "DOWN"; const d = e.arrivalDestinations(dir)
            e.introduceTrain((["EXPRESS", "PASSENGER", "FREIGHT", "LOCO"] as const)[rnd(4)], dir, d[rnd(d.length)]) } break
        }
      }
      e.step()
      if (i % 4 === 0) assertSafe(e)
    }
  })
}
