import test from "node:test"
import assert from "node:assert/strict"
import { Engine } from "../lib/sim/engine"
import { APPROACH_LOCK_TIME, POINT_THROW_TIME } from "../lib/sim/interlocking"
import { WORLD_W } from "../lib/sim/layout"
import { dist } from "../lib/sim/geometry"
import { aspect, engine, reasons, run, runUntil, train } from "./helpers"

test("1. a valid route is established: points move, lock, then the signal clears", () => {
  const e = engine(true)
  assert.ok(e.setRoute("S1-PF1").ok)
  assert.equal(aspect(e, "S1"), "RED", "red while points move")
  assert.ok(e.interlocking.points.P3.moving)
  run(e, POINT_THROW_TIME + 0.2)
  assert.equal(e.interlocking.points.P3.position, "REVERSE")
  assert.equal(e.interlocking.active.get("S1-PF1")!.phase, "LOCKED")
  assert.equal(aspect(e, "S1"), "YELLOW")
})

test("2. an unavailable route is rejected with a reason and changes nothing", () => {
  const e = engine(true)
  e.setRoadBlocked("PF2", true)
  const r = e.setRoute("S1-PF2")
  assert.equal(r.ok, false)
  assert.match(reasons(r), /blocked to traffic/)
  assert.equal(e.interlocking.active.size, 0)
})

test("3. conflicting routes cannot be set together; parallel ones can", () => {
  const e = engine(true)
  assert.ok(e.setRoute("S1-PF2").ok)
  const r = e.setRoute("S2-PF2")
  assert.equal(r.ok, false)
  assert.match(reasons(r), /Conflicts with route/)
  assert.ok(e.setRoute("S2-PF3").ok)
})

test("3b. over every pair of routes, two set routes never need the same track or opposite points", () => {
  const e = engine(true)
  const routes = Object.values(e.layout.routes)
  let allowed = 0
  for (const a of routes) for (const b of routes) {
    if (a === b) continue
    e.interlocking.active.clear()
    for (const p of Object.values(e.interlocking.points)) Object.assign(p, { position: "NORMAL", target: "NORMAL", moving: false, travel: 0 })
    assert.ok(e.interlocking.setRoute(a.id).ok, a.id)
    const second = e.interlocking.setRoute(b.id).ok
    const shares = a.sections.some((s) => b.sections.includes(s))
    const opposed = [...a.points, ...(a.overlap?.points ?? [])]
      .some((p) => [...b.points, ...(b.overlap?.points ?? [])].some((q) => q.id === p.id && q.position !== p.position))
    if (second) allowed++
    if (shares || opposed || a.entry === b.entry) assert.ok(!second, `${a.id} + ${b.id}`)
  }
  assert.ok(allowed > 0)
})

test("3c. flank protection: no signal leading into the side of a set route can be cleared", () => {
  const e = engine(true)
  const routes = Object.values(e.layout.routes)
  for (const a of routes) {
    for (const f of a.flankSignals) for (const b of routes.filter((r) => r.entry === f)) {
      e.interlocking.active.clear()
      for (const p of Object.values(e.interlocking.points)) Object.assign(p, { position: "NORMAL", target: "NORMAL", moving: false, travel: 0 })
      e.interlocking.setRoute(a.id)
      assert.ok(!e.interlocking.setRoute(b.id).ok, `${b.id} into flank of ${a.id}`)
    }
  }
})

test("4. an occupied section prevents route setting", () => {
  const e = engine()
  const r = e.setRoute("S1-PF1") // WAP4-1 stands in platform 1
  assert.equal(r.ok, false)
  assert.match(reasons(r), /TC24 occupied/)
})

test("5 and 6. points lock after the route is set and refuse manual operation", () => {
  const e = engine(true)
  assert.ok(e.operatePoint("P3").ok)
  run(e, 5)
  assert.equal(e.interlocking.points.P3.position, "REVERSE")
  e.setRoute("S1-PF2")
  run(e, 5)
  assert.equal(e.interlocking.points.P3.position, "NORMAL")
  const r = e.operatePoint("P3")
  assert.equal(r.ok, false)
  assert.match(r.message, /locked NORMAL by route/)
  assert.equal(e.interlocking.points.P3.position, "NORMAL")
})

test("6b. a point cannot be moved under a train", () => {
  const e = engine()
  e.setRoute("S1-PF2")
  runUntil(e, "train on P3", () => e.interlocking.occupied.has("TC05"))
  e.interlocking.active.clear() // take the route lock away: occupancy alone must still hold it
  const r = e.operatePoint("P3")
  assert.equal(r.ok, false)
  assert.match(r.message, /TC05 is occupied/)
})

test("7. signals clear only for locked, detected, clear routes, and the distant repeats the home", () => {
  const e = engine(true)
  for (const s of Object.values(e.layout.signals)) {
    if (s.kind !== "distant" && s.kind !== "advanced") assert.equal(aspect(e, s.id), "RED")
  }
  assert.equal(aspect(e, "D1"), "YELLOW")
  e.setRoute("S1-PF2")
  run(e, 1)
  assert.equal(aspect(e, "S1"), "YELLOW", "starter ahead still at danger")
  assert.equal(aspect(e, "D1"), "DOUBLE_YELLOW")
  e.setRoute("S5-EAST")
  run(e, 1)
  assert.equal(aspect(e, "S1"), "GREEN")
  assert.equal(aspect(e, "D1"), "GREEN")
})

test("8 and 11. signal returns to danger as the train passes, and occupancy follows the train", () => {
  const e = engine()
  e.setRoute("S1-PF2")
  const seen: string[] = []
  let cleared = false
  runUntil(e, "berthed", () => {
    for (const s of e.sectionsUnder(train(e, "WAP7-1"))) if (!seen.includes(s)) seen.push(s)
    if (aspect(e, "S1") !== "RED") cleared = true
    if (e.interlocking.occupied.has("TC03")) assert.equal(aspect(e, "S1"), "RED")
    return e.berthedRoad(train(e, "WAP7-1")) === "PF2" && train(e, "WAP7-1").speed === 0
  })
  assert.ok(cleared)
  assert.deepEqual(seen, ["TC01", "TC02", "TC03", "TC04", "TC05", "TC06"])
  assert.deepEqual([...e.sectionsUnder(train(e, "WAP7-1"))], ["TC06"])
})

test("12. sections release one by one behind the train, the overlap only after it has stopped", () => {
  const e = engine()
  e.setRoute("S1-PF2")
  const t = train(e, "WAP7-1")
  const order: string[] = []
  let stoppedAt = 0
  let overlapGone = 0
  runUntil(e, "route gone", () => {
    const ar = e.interlocking.active.get("S1-PF2")
    if (ar) for (const s of ar.released) if (!order.includes(s)) {
      if (s !== "TC06") assert.ok(!e.interlocking.occupied.has(s), `${s} released while occupied`)
      order.push(s)
    }
    if (!stoppedAt && t.speed === 0 && order.length) stoppedAt = e.time
    if (!ar) overlapGone = e.time
    return !ar
  })
  assert.deepEqual(order.slice(0, 3), ["TC03", "TC04", "TC05"])
  assert.ok(stoppedAt > 0 && overlapGone > stoppedAt)
  assert.equal(e.interlocking.pointLock("P3"), null)
})

test("12b. cancelling: free with no train near, time-locked with one approaching, refused once in use", () => {
  const quiet = engine(true)
  quiet.setRoute("S1-PF2")
  run(quiet, 1)
  assert.ok(quiet.cancelRoute("S1-PF2").ok)
  assert.equal(quiet.interlocking.active.size, 0)
  assert.equal(aspect(quiet, "S1"), "RED")

  const e = engine()
  e.setRoute("S1-PF2")
  run(e, 1)
  assert.ok(e.cancelRoute("S1-PF2").ok)
  assert.equal(aspect(e, "S1"), "RED")
  run(e, APPROACH_LOCK_TIME - 2)
  assert.ok(e.interlocking.active.has("S1-PF2"), "still approach locked")
  assert.equal(e.operatePoint("P3").ok, false)
  run(e, 3)
  assert.equal(e.interlocking.active.size, 0)

  e.setRoute("S1-PF2")
  runUntil(e, "in use", () => e.interlocking.active.get("S1-PF2")?.phase === "IN_USE")
  assert.equal(e.cancelRoute("S1-PF2").ok, false)
})

test("13. reset restores the initial state exactly", () => {
  const view = (e: Engine) => JSON.stringify({
    time: e.time, trains: e.trains, points: e.interlocking.points, aspects: e.interlocking.aspects,
    active: [...e.interlocking.active], occupied: [...e.interlocking.occupied], log: e.log, blocked: [...e.interlocking.blockedRoads],
  })
  const fresh = view(new Engine())
  const e = engine()
  e.setRoadBlocked("PF3", true)
  e.setRoute("S1-PF2")
  e.operatePoint("P12")
  run(e, 200)
  e.reset()
  assert.equal(view(e), fresh)
})

test("layout: no two unconnected tracks come close, and all but the yard ends join up", () => {
  const { segments, signals } = new Engine().layout
  const list = Object.values(segments)
  for (const a of list) for (const b of list) {
    if (a.id >= b.id || [a.from, a.to].some((n) => n === b.from || n === b.to)) continue
    const gap = Math.min(...a.poly.pts.flatMap((p) => b.poly.pts.map((q) => dist(p, q))))
    const siblings = a.section === b.section
    assert.ok(gap > 14 || siblings, `${a.id} is ${gap.toFixed(0)} from ${b.id}`)
  }
  for (const s of Object.values(signals)) assert.ok(s.at.x > 0 && s.at.x < WORLD_W)
})
