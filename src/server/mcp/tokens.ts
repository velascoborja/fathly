import { createHash, randomBytes } from "node:crypto"
import { Prisma } from "@prisma/client"

import {
  MCP_TOKEN_PREFIX,
  MCP_TOKENS_PER_USER_LIMIT,
  extractMcpToken,
  mcpTokenDisplayPrefix,
} from "@/lib/mcp/tokens"
import { prisma } from "@/lib/prisma"

export type McpTokenSummary = {
  id: string
  name: string
  tokenPrefix: string
  createdAt: string
  lastUsedAt: string | null
}

export function generateMcpToken() {
  return MCP_TOKEN_PREFIX + randomBytes(32).toString("base64url")
}

// Tokens are 256-bit random values, so a plain SHA-256 digest is enough to store
// them and look them up without keeping the plaintext.
export function hashMcpToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex")
}

const summarySelect = { id: true, name: true, tokenPrefix: true, createdAt: true, lastUsedAt: true } as const

function toSummary(row: { id: string; name: string; tokenPrefix: string; createdAt: Date; lastUsedAt: Date | null }): McpTokenSummary {
  return {
    id: row.id,
    name: row.name,
    tokenPrefix: row.tokenPrefix,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  }
}

export async function listMcpTokensForUser(userId: string) {
  const rows = await prisma.mcpToken.findMany({
    where: { userId },
    select: summarySelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  })
  return rows.map(toSummary)
}

export async function createMcpTokenForUser(userId: string, name: string) {
  const existing = await prisma.mcpToken.count({ where: { userId } })
  if (existing >= MCP_TOKENS_PER_USER_LIMIT) return { ok: false as const, error: "tokenLimitReached" as const }

  const token = generateMcpToken()
  const row = await prisma.mcpToken.create({
    data: { userId, name, tokenHash: hashMcpToken(token), tokenPrefix: mcpTokenDisplayPrefix(token) },
    select: summarySelect,
  })

  // The plaintext token is returned once and never stored.
  return { ok: true as const, token, summary: toSummary(row) }
}

export async function revokeMcpTokenForUser(userId: string, tokenId: string) {
  const { count } = await prisma.mcpToken.deleteMany({ where: { id: tokenId, userId } })
  return count > 0
}

export async function authenticateMcpRequest(headers: Pick<Headers, "get">) {
  const token = extractMcpToken(headers)
  if (!token) return null

  try {
    const row = await prisma.mcpToken.update({
      where: { tokenHash: hashMcpToken(token) },
      data: { lastUsedAt: new Date() },
      select: { userId: true },
    })
    return { userId: row.userId }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return null
    throw error
  }
}
