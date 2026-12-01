// Client-safe helpers. Token generation, hashing and storage live in src/server/mcp/tokens.ts.

export const MCP_TOKEN_PREFIX = "fathly_mcp_"
export const MCP_TOKEN_NAME_MAX_LENGTH = 60
export const MCP_TOKENS_PER_USER_LIMIT = 10
export const MCP_API_KEY_HEADER = "x-api-key"
export const MCP_ENDPOINT_PATH = "/api/mcp"

const TOKEN_BODY_PATTERN = /^[A-Za-z0-9_-]{43}$/
const DISPLAY_PREFIX_LENGTH = MCP_TOKEN_PREFIX.length + 4

export function isWellFormedMcpToken(token: string) {
  return token.startsWith(MCP_TOKEN_PREFIX) && TOKEN_BODY_PATTERN.test(token.slice(MCP_TOKEN_PREFIX.length))
}

export function mcpTokenDisplayPrefix(token: string) {
  return token.slice(0, DISPLAY_PREFIX_LENGTH)
}

export function parseBearerToken(authorization: string | null | undefined) {
  if (!authorization) return null
  const match = /^Bearer\s+(\S+)\s*$/i.exec(authorization)
  if (!match) return null
  return isWellFormedMcpToken(match[1]) ? match[1] : null
}

// Clients send the token as `Authorization: Bearer <token>` or, where that header
// can't be set (claude.ai custom connectors), as `x-api-key: <token>`.
export function extractMcpToken(headers: Pick<Headers, "get">) {
  const bearer = parseBearerToken(headers.get("authorization"))
  if (bearer) return bearer
  const apiKey = headers.get(MCP_API_KEY_HEADER)?.trim()
  return apiKey && isWellFormedMcpToken(apiKey) ? apiKey : null
}

export function normalizeMcpTokenName(value: unknown) {
  if (typeof value !== "string") return null
  const name = value.trim()
  if (name.length === 0 || name.length > MCP_TOKEN_NAME_MAX_LENGTH) return null
  return name
}
