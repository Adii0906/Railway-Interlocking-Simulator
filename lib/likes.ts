/**
 * Likes, stored as a Redis set of visitor ids. A set cannot hold the same member twice,
 * so the database itself guarantees one like per visitor, however many requests race.
 *
 * Talks to Upstash Redis (Vercel Marketplace) over its REST API.
 */
const KEY = "interlocking:likes"

export class LikesNotConfigured extends Error {}

export interface Likes { count: number; liked: boolean }

async function pipeline(commands: string[][]): Promise<number[]> {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN
  if (!url || !token) throw new LikesNotConfigured("No Redis database is connected")
  const res = await fetch(`${url}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(commands),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) throw new Error(`Redis answered HTTP ${res.status}`)
  const replies = (await res.json()) as { result?: unknown; error?: string }[]
  return replies.map((r) => {
    if (typeof r.result !== "number") throw new Error(r.error ?? "Unexpected Redis reply")
    return r.result
  })
}

export async function readLikes(visitor: string): Promise<Likes> {
  const [count, liked] = await pipeline([["SCARD", KEY], ["SISMEMBER", KEY, visitor]])
  return { count, liked: liked === 1 }
}

export async function addLike(visitor: string): Promise<Likes> {
  const [, count] = await pipeline([["SADD", KEY, visitor], ["SCARD", KEY]])
  return { count, liked: true }
}
