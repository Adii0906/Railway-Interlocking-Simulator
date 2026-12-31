import { NextResponse, type NextRequest } from "next/server"
import { addLike, LikesNotConfigured, readLikes, type Likes } from "@/lib/likes"

const COOKIE = "visitor"
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function visitorOf(req: NextRequest): string | null {
  const id = req.cookies.get(COOKIE)?.value
  return id && UUID.test(id) ? id : null
}

async function answer(work: () => Promise<Likes>) {
  try {
    return NextResponse.json(await work(), { headers: { "Cache-Control": "no-store" } })
  } catch (err) {
    console.error("Likes:", err instanceof Error ? err.message : err)
    return NextResponse.json({ error: "Likes are unavailable" }, { status: err instanceof LikesNotConfigured ? 503 : 502 })
  }
}

/** Current count, and whether this visitor has liked. Gives a new visitor an anonymous id. */
export async function GET(req: NextRequest) {
  const known = visitorOf(req)
  const visitor = known ?? crypto.randomUUID()
  const res = await answer(() => readLikes(visitor))
  if (!known) {
    res.cookies.set(COOKIE, visitor, {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 400 * 24 * 3600,
    })
  }
  return res
}

/** Without the id from GET a repeat could not be recognised, so the like is refused. */
export async function POST(req: NextRequest) {
  const visitor = visitorOf(req)
  if (!visitor) return NextResponse.json({ error: "Cookies are needed to like" }, { status: 400 })
  return answer(() => addLike(visitor))
}
