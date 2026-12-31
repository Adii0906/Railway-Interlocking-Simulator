import test from "node:test"
import assert from "node:assert/strict"
import { addLike, LikesNotConfigured, readLikes } from "../lib/likes"
import { startFakeRedis } from "./fake-redis"

test("likes: one per visitor even when requests race, independent between visitors", async () => {
  await assert.rejects(readLikes("a"), LikesNotConfigured)
  const redis = await startFakeRedis()
  process.env.KV_REST_API_URL = redis.url
  process.env.KV_REST_API_TOKEN = "test"
  try {
    assert.deepEqual(await readLikes("a"), { count: 0, liked: false })
    await Promise.all(Array.from({ length: 20 }, () => addLike("a")))
    assert.deepEqual(await readLikes("a"), { count: 1, liked: true })
    assert.deepEqual(await readLikes("b"), { count: 1, liked: false })
    assert.deepEqual(await addLike("b"), { count: 2, liked: true })
    process.env.KV_REST_API_TOKEN = "wrong"
    await assert.rejects(readLikes("a"), /HTTP 401/)
  } finally {
    redis.stop()
  }
})
