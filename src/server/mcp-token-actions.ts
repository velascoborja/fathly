"use server"

import { revalidatePath } from "next/cache"

import { getServerDictionary } from "@/lib/i18n/server"
import { normalizeMcpTokenName } from "@/lib/mcp/tokens"
import { requireUser } from "@/server/household"
import { createMcpTokenForUser, revokeMcpTokenForUser } from "@/server/mcp/tokens"

export type McpTokenCreateResult = { token: string; error?: never } | { error: string; token?: never }

export async function createMcpToken(formData: FormData): Promise<McpTokenCreateResult> {
  const user = await requireUser()
  const dictionary = await getServerDictionary()
  const name = normalizeMcpTokenName(formData.get("name"))
  if (!name) return { error: dictionary.settings.mcp.nameError }

  const result = await createMcpTokenForUser(user.id, name)
  if (!result.ok) return { error: dictionary.settings.mcp.limitError }

  revalidatePath("/settings")
  return { token: result.token }
}

export async function revokeMcpToken(tokenId: string) {
  const user = await requireUser()
  const dictionary = await getServerDictionary()
  if (typeof tokenId !== "string" || !(await revokeMcpTokenForUser(user.id, tokenId))) {
    return { error: dictionary.settings.mcp.revokeError }
  }
  revalidatePath("/settings")
  return {}
}
