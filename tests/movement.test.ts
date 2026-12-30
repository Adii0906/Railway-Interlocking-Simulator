import test from "node:test"
import assert from "node:assert/strict"
import { dist } from "../lib/sim/geometry"
import { assertSafe, engine, run, runUntil, train } from "./helpers"
import type { Train } from "../lib/sim/train"

test("9. every route carries a train over exactly its own sections and turnouts", () => {
  for (const def of Object.values(engine(true).layout.routes)) {
    const e = engine(true)
    const entry = e.layout.signals[def.entry]
    let t: Train
    if (entry.kind === "home") {
      const id = e.introduceTrain("LOCO", def.dir, def.destination)
      e.step()
      t = train(e, id)
    } else {
      const id = e.introduceTrain("LOCO", "UP", "PF2")
      e.step()
      t = train(e, id)
      t.dir = def.dir
      t.trail = [e.layout.sections[entry.approach[0]].segments[0]]
      t.head = e.layout.segments[t.trail[0]].poly.length - 12
      t.speed = 0
      t.destination = null
      e.step()
    }
    assert.ok(e.setRoute(def.id).ok, def.id)
    const visited = new Set<string>()
    runUntil(e, `${def.id} complete`, () => {
      assertSafe(e)
      for (const s of t.occupiedSegments(e.layout)) visited.add(s)
      return !e.interlocking.active.has(def.id)
    })
    for (const s of def.segments) assert.ok(visited.has(s), `${def.id} missed ${s}`)
    for (const p of def.points) for (const end of e.layout.points[p.id].ends) {
      const wrong = p.position === "NORMAL" ? end.reverse : end.normal
      if (!def.segments.includes(wrong)) assert.ok(!visited.has(wrong), `${def.id} took the wrong leg of ${p.id}`)
    }
    if (def.kind === "arrival") {
      runUntil(e, `${def.id} berths`, () => t.speed === 0)
      assert.equal(e.berthedRoad(t), def.destination)
    }
  }
})

test("9b. trains turn through curves smoothly and never jump", () => {
  const e = engine()
  e.setRoute("S1-PF4")
  let last = train(e, "WAP7-1").vehicles(e.layout)
  let maxTurn = 0
  runUntil(e, "berthed in 4", () => {
    const now = train(e, "WAP7-1").vehicles(e.layout)
    now.forEach((v, i) => {
      assert.ok(dist(v, last[i]) < 1.5, `vehicle jumped ${dist(v, last[i])}`)
      const turn = Math.abs(Math.atan2(Math.sin(v.angle - last[i].angle), Math.cos(v.angle - last[i].angle)))
      assert.ok(turn < 0.2, `vehicle snapped round by ${turn}`)
      maxTurn = Math.max(maxTurn, Math.abs(v.angle))
    })
    last = now
    return e.berthedRoad(train(e, "WAP7-1")) === "PF4" && train(e, "WAP7-1").speed === 0
  })
  assert.ok(maxTurn > 0.3)
})

test("10. a train stops short of a signal at danger and goes when it clears", () => {
  const e = engine()
  const t = train(e, "WAP7-1")
  runUntil(e, "stopped", () => t.speed === 0)
  const { x } = t.poseAt(e.layout, 0)
  const s1 = e.layout.signals.S1.at.x
  assert.ok(x < s1 && s1 - x < 20, `stopped ${s1 - x} m short`)
  run(e, 60)
  assert.equal(t.speed, 0)
  assert.match(e.report(t).reason, /S1 is at danger: no route is set/)
  e.setRoute("S1-PF2")
  run(e, 15)
  assert.ok(t.speed > 0)
})

test("deterministic: the same commands give the same result", () => {
  const play = () => {
    const e = engine()
    e.autoRouting = true
    e.introduceTrain("FREIGHT", "DOWN", "GL")
    run(e, 900)
    return JSON.stringify([e.trains, e.log])
  }
  assert.equal(play(), play())
})

test("a train sent to another road stops there", () => {
  const e = engine()
  e.setRoute("S1-PF3")
  runUntil(e, "berthed", () => e.berthedRoad(train(e, "WAP7-1")) === "PF3" && train(e, "WAP7-1").speed === 0)
  assert.equal(train(e, "WAP7-1").destination, null)
})

test("a berthed train can change ends and leave the other way", () => {
  const e = engine()
  assert.ok(e.assignDestination("WAP4-1", "WEST").ok)
  assert.equal(train(e, "WAP4-1").dir, "DOWN")
  assert.ok(e.setRoute("S4-WEST").ok)
  runUntil(e, "departed", () => e.departed === 1)
})

test("WAP-4 and WAP-7 sound the horn once when starting from a platform, and other trains never do", () => {
  const e = engine()
  e.setRoute("S3-EAST")
  runUntil(e, "WAP-4 gone", () => e.departed === 1)
  assert.deepEqual(e.hornQueue, ["WAP4"])
  e.setRoute("S1-PF2")
  runUntil(e, "WAP-7 berthed", () => train(e, "WAP7-1").dwell !== null)
  assert.deepEqual(e.hornQueue, ["WAP4"], "silent on the approach and on arrival")
  e.setRoute("S5-EAST")
  runUntil(e, "WAP-7 gone", () => e.departed === 2)
  assert.deepEqual(e.hornQueue, ["WAP4", "WAP7"])

  e.introduceTrain("FREIGHT", "DOWN", "PF3")
  e.setRoute("S2-PF3")
  runUntil(e, "goods berthed", () => train(e, "WDG4-2")?.dwell != null)
  e.setRoute("S8-WEST")
  runUntil(e, "goods gone", () => e.departed === 3)
  assert.deepEqual(e.hornQueue, ["WAP4", "WAP7"])
})
