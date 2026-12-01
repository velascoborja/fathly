import { describe, expect, it } from "vitest"

import {
  MCP_TOKEN_PREFIX,
  extractMcpToken,
  isWellFormedMcpToken,
  mcpTokenDisplayPrefix,
  normalizeMcpTokenName,
  parseBearerToken,
} from "@/lib/mcp/tokens"
import { generateMcpToken, hashMcpToken } from "@/server/mcp/tokens"

const token = `${MCP_TOKEN_PREFIX}${"a".repeat(43)}`
const other = `${MCP_TOKEN_PREFIX}${"b".repeat(43)}`

function headers(values: Record<string, string>) {
  return new Headers(values)
}

describe("MCP token helpers", () => {
  it("generates well-formed 256-bit tokens with the Fathly prefix", () => {
    const generated = generateMcpToken()
    expect(generated.startsWith("fathly_mcp_")).toBe(true)
    expect(isWellFormedMcpToken(generated)).toBe(true)
    expect(generateMcpToken()).not.toBe(generated)
  })

  it("hashes tokens deterministically with SHA-256", () => {
    expect(hashMcpToken(token)).toMatch(/^[0-9a-f]{64}$/)
    expect(hashMcpToken(token)).toBe(hashMcpToken(token))
    expect(hashMcpToken(token)).not.toBe(hashMcpToken(other))
  })

  it("rejects malformed tokens before any lookup", () => {
    expect(isWellFormedMcpToken(token)).toBe(true)
    expect(isWellFormedMcpToken(`${MCP_TOKEN_PREFIX}short`)).toBe(false)
    expect(isWellFormedMcpToken(`gridly_mcp_${"a".repeat(43)}`)).toBe(false)
    expect(isWellFormedMcpToken(`${MCP_TOKEN_PREFIX}${"a".repeat(42)}!`)).toBe(false)
    expect(parseBearerToken(`Basic ${token}`)).toBeNull()
    expect(parseBearerToken(`bearer ${token}`)).toBe(token)
  })

  it("reads the token from Authorization or x-api-key, preferring Authorization", () => {
    expect(extractMcpToken(headers({ authorization: `Bearer ${token}` }))).toBe(token)
    expect(extractMcpToken(headers({ "x-api-key": ` ${token} ` }))).toBe(token)
    expect(extractMcpToken(headers({ authorization: `Bearer ${token}`, "x-api-key": other }))).toBe(token)
    expect(extractMcpToken(headers({ authorization: "Bearer nope", "x-api-key": other }))).toBe(other)
    expect(extractMcpToken(headers({}))).toBeNull()
    expect(extractMcpToken(headers({ "x-api-key": "nope" }))).toBeNull()
  })

  it("shows only a short prefix of the token", () => {
    expect(mcpTokenDisplayPrefix(token)).toBe(`${MCP_TOKEN_PREFIX}aaaa`)
  })

  it("normalizes token names to 1-60 trimmed characters", () => {
    expect(normalizeMcpTokenName("  Claude  ")).toBe("Claude")
    expect(normalizeMcpTokenName("   ")).toBeNull()
    expect(normalizeMcpTokenName("x".repeat(61))).toBeNull()
    expect(normalizeMcpTokenName(null)).toBeNull()
  })
})
