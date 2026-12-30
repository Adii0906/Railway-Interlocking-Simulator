import test from "node:test"
import assert from "node:assert/strict"
import { STEP } from "../lib/sim/engine"
import { assertSafe, engine } from "./helpers"

test("14. automatic working moves many trains with no conflict and no signal passed at danger", () => {
  const e = engine()
  e.autoRouting = true
  const kinds = ["EXPRESS", "PASSENGER", "FREIGHT", "LOCO"] as const
  for (let i = 0; i < 16; i++) {
    const dir = i % 2 ? "UP" : "DOWN"
    const options = e.arrivalDestinations(dir).filter((d) => !["LS1", "LS2", "GS1", "GS2"].includes(d))
    e.introduceTrain(kinds[i % 4], dir, options[i % options.length])
  }
  for (let i = 0; i < 9000 / STEP; i++) {
    e.step()
    if (i % 4 === 0) assertSafe(e)
  }
  assert.equal(e.log.filter((l) => /passed S\d+ at RED/.test(l.msg)).length, 0)
  assert.ok(e.departed >= 12, `only ${e.departed} trains worked through; left: ${e.trains.map((t) => `${t.id} ${e.report(t).reason}`)}`)
})
