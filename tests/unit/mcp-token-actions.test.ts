import { beforeEach, describe, expect, it, vi } from "vitest"

import { dictionaries } from "@/lib/i18n/dictionaries"

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  revalidatePath: vi.fn(),
  prisma: {
    mcpToken: {
      count: vi.fn(),
      create: vi.fn(),
      deleteMany: vi.fn(),
      update: vi.fn(),
    },
  },
}))

vi.mock("@/server/household", () => ({ requireUser: mocks.requireUser }))
vi.mock("@/lib/i18n/server", () => ({ getServerDictionary: async () => dictionaries.en }))
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }))
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }))

import { createMcpToken, revokeMcpToken } from "@/server/mcp-token-actions"
import { authenticateMcpRequest, hashMcpToken } from "@/server/mcp/tokens"
import { Prisma } from "@prisma/client"

function form(name: unknown) {
  const data = new FormData()
  if (typeof name === "string") data.set("name", name)
  return data
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.requireUser.mockResolvedValue({ id: "user-1" })
  mocks.prisma.mcpToken.count.mockResolvedValue(0)
  mocks.prisma.mcpToken.create.mockImplementation(async ({ data }) => ({
    id: "t1",
    name: data.name,
    tokenPrefix: data.tokenPrefix,
    createdAt: new Date(),
    lastUsedAt: null,
  }))
})

describe("MCP token actions", () => {
  it("creates a token for the signed-in user and stores only its hash", async () => {
    const result = await createMcpToken(form("  Claude "))
    expect(result.token).toMatch(/^fathly_mcp_[A-Za-z0-9_-]{43}$/)
    const { data } = mocks.prisma.mcpToken.create.mock.calls[0][0]
    expect(data).toEqual({
      userId: "user-1",
      name: "Claude",
      tokenHash: hashMcpToken(result.token!),
      tokenPrefix: result.token!.slice(0, 15),
    })
    expect(JSON.stringify(data)).not.toContain(result.token)
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/settings")
  })

  it("rejects invalid names and the 11th token", async () => {
    expect(await createMcpToken(form(" "))).toEqual({ error: dictionaries.en.settings.mcp.nameError })
    mocks.prisma.mcpToken.count.mockResolvedValue(10)
    expect(await createMcpToken(form("Claude"))).toEqual({ error: dictionaries.en.settings.mcp.limitError })
    expect(mocks.prisma.mcpToken.create).not.toHaveBeenCalled()
  })

  it("revokes only the user's own tokens", async () => {
    mocks.prisma.mcpToken.deleteMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 })
    expect(await revokeMcpToken("t1")).toEqual({})
    expect(mocks.prisma.mcpToken.deleteMany).toHaveBeenCalledWith({ where: { id: "t1", userId: "user-1" } })
    expect(await revokeMcpToken("someone-else")).toEqual({ error: dictionaries.en.settings.mcp.revokeError })
  })

  it("authenticates by token hash and treats unknown tokens as unauthorized", async () => {
    const token = `fathly_mcp_${"a".repeat(43)}`
    mocks.prisma.mcpToken.update.mockResolvedValueOnce({ userId: "user-1" })
    expect(await authenticateMcpRequest(new Headers({ "x-api-key": token }))).toEqual({ userId: "user-1" })
    expect(mocks.prisma.mcpToken.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenHash: hashMcpToken(token) } })
    )

    mocks.prisma.mcpToken.update.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("not found", { code: "P2025", clientVersion: "test" })
    )
    expect(await authenticateMcpRequest(new Headers({ authorization: `Bearer ${token}` }))).toBeNull()

    expect(await authenticateMcpRequest(new Headers({ authorization: "Bearer bad" }))).toBeNull()
    expect(mocks.prisma.mcpToken.update).toHaveBeenCalledTimes(2)
  })
})
