import { readFileSync } from "node:fs"
import path from "node:path"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ authenticate: vi.fn(), createServer: vi.fn() }))

vi.mock("@/server/mcp/tokens", () => ({ authenticateMcpRequest: mocks.authenticate }))
vi.mock("@/server/mcp/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/mcp/server")>()
  mocks.createServer.mockImplementation(actual.createFathlyMcpServer)
  return { ...actual, createFathlyMcpServer: mocks.createServer }
})
vi.mock("@/lib/prisma", () => ({ prisma: {} }))

import { DELETE, GET, POST } from "@/app/api/mcp/route"

function rpc(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify(body),
  })
}

const initialize = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1.0.0" } },
}

beforeEach(() => {
  mocks.authenticate.mockReset()
  mocks.createServer.mockClear()
})

describe("MCP route", () => {
  it("rejects requests without a valid token before building the server", async () => {
    mocks.authenticate.mockResolvedValue(null)
    const response = await POST(rpc(initialize))
    expect(response.status).toBe(401)
    expect(response.headers.get("WWW-Authenticate")).toBe('Bearer realm="fathly-mcp"')
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(mocks.createServer).not.toHaveBeenCalled()
  })

  it("serves the MCP protocol for the token owner without caching", async () => {
    mocks.authenticate.mockResolvedValue({ userId: "user-1" })
    const response = await POST(rpc(initialize, { authorization: "Bearer token" }))
    expect(response.status).toBe(200)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    const body = await response.json()
    expect(body.result.serverInfo).toEqual({ name: "fathly", version: "1.0.0" })
    expect(mocks.createServer).toHaveBeenCalledWith("user-1")
  })

  it("has no GET stream or DELETE session", async () => {
    for (const handler of [GET, DELETE]) {
      const response = await handler()
      expect(response.status).toBe(405)
      expect(response.headers.get("Allow")).toBe("POST")
    }
  })

  it("authenticates with tokens, not the session cookie, and the server never writes", () => {
    const root = path.resolve(__dirname, "../..")
    const route = readFileSync(path.join(root, "src/app/api/mcp/route.ts"), "utf8")
    expect(route).not.toMatch(/@\/auth|requireUser|cookies\(/)
    for (const file of ["src/server/mcp/server.ts", "src/server/mcp/households.ts", "src/server/budget-queries.ts"]) {
      const source = readFileSync(path.join(root, file), "utf8")
      expect(source).not.toMatch(/\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/)
      expect(source).not.toMatch(/\$transaction|\$executeRaw|\$queryRaw/)
    }
  })
})
