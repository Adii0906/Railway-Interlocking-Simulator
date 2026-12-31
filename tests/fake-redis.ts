/** In-memory stand-in for the Upstash REST API, for tests only. */
import { createServer } from "node:http"

export function startFakeRedis(port = 0) {
  const sets = new Map<string, Set<string>>()
  const run = ([cmd, key, member]: string[]) => {
    const set = sets.get(key) ?? sets.set(key, new Set()).get(key)!
    if (cmd === "SCARD") return set.size
    if (cmd === "SISMEMBER") return Number(set.has(member))
    if (cmd !== "SADD") throw new Error(`Unsupported ${cmd}`)
    const added = Number(!set.has(member))
    set.add(member)
    return added
  }
  const server = createServer((req, res) => {
    let body = ""
    req.on("data", (c) => { body += c })
    req.on("end", () => {
      if (req.url !== "/pipeline" || req.headers.authorization !== "Bearer test") return void res.writeHead(401).end("{}")
      res.end(JSON.stringify((JSON.parse(body) as string[][]).map((c) => ({ result: run(c) }))))
    })
  })
  return new Promise<{ url: string; stop: () => void }>((resolve) => server.listen(port, "127.0.0.1", () => {
    const address = server.address() as { port: number }
    resolve({ url: `http://127.0.0.1:${address.port}`, stop: () => { server.close() } })
  }))
}
