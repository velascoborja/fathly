import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Row = Record<string, unknown>

const db = vi.hoisted(() => {
  const now = new Date("2026-11-01T10:00:00Z")
  const households = [
    { id: "h1", name: "Casa" },
    { id: "h2", name: "Playa" },
    { id: "h3", name: "Ajeno" },
  ]
  const members = [
    { id: "m1", householdId: "h1", userId: "solo", role: "OWNER", createdAt: now },
    { id: "m2", householdId: "h1", userId: "multi", role: "VIEWER", createdAt: now },
    { id: "m3", householdId: "h2", userId: "multi", role: "EDITOR", createdAt: new Date("2026-11-02T10:00:00Z") },
    { id: "m4", householdId: "h3", userId: "stranger", role: "OWNER", createdAt: now },
  ]
  const plans = [
    { id: "p1", householdId: "h1", name: "Plan actual", status: "ACTIVE", lowMonthlyMarginBasisPoints: 500, onboardingCompletedAt: now, createdAt: now },
    { id: "c1", householdId: "h1", name: "Enero", status: "ARCHIVED", lowMonthlyMarginBasisPoints: 500, onboardingCompletedAt: now, createdAt: now },
    { id: "p3", householdId: "h3", name: "Plan actual", status: "ACTIVE", lowMonthlyMarginBasisPoints: 500, onboardingCompletedAt: now, createdAt: now },
    { id: "c3", householdId: "h3", name: "Secreto", status: "ARCHIVED", lowMonthlyMarginBasisPoints: 500, onboardingCompletedAt: now, createdAt: now },
  ]
  const deposits = [
    { id: "d1", householdId: "h1", planId: "p1", name: "Ana", amountCents: 150_000, status: "ACTIVE", notes: null },
    { id: "d2", householdId: "h1", planId: "p1", name: "Luis", amountCents: 100_000, status: "ACTIVE", notes: "Nómina" },
    { id: "d3", householdId: "h1", planId: "c1", name: "Ana", amountCents: 200_000, status: "ACTIVE", notes: null },
    { id: "d9", householdId: "h3", planId: "p3", name: "Otro", amountCents: 999_999, status: "ACTIVE", notes: null },
  ]
  const commitments = [
    { id: "k1", householdId: "h1", planId: "p1", name: "Alquiler", category: "Casa", frequency: "MONTHLY", amountMode: "FIXED", amountCents: 120_000, status: "ACTIVE", notes: null, parts: [] },
    { id: "k2", householdId: "h1", planId: "p1", name: "Seguro", category: "Coche", frequency: "ANNUAL", amountMode: "FIXED", amountCents: 60_000, status: "ACTIVE", notes: null, parts: [] },
    { id: "k3", householdId: "h1", planId: "c1", name: "Alquiler", category: "Casa", frequency: "MONTHLY", amountMode: "FIXED", amountCents: 100_000, status: "ACTIVE", notes: null, parts: [] },
  ]
  const calls: string[] = []

  const householdOf = (id: string) => households.find((h) => h.id === id)!
  const memberCount = (householdId: string) => members.filter((m) => m.householdId === householdId).length
  const checkpointCount = (householdId: string) =>
    plans.filter((p) => p.householdId === householdId && p.status === "ARCHIVED").length
  const withItems = (plan: (typeof plans)[number]) => ({
    ...plan,
    household: householdOf(plan.householdId),
    deposits: deposits.filter((d) => d.planId === plan.id),
    commitments: commitments.filter((c) => c.planId === plan.id),
  })
  const membership = (m: (typeof members)[number]) => {
    const active = plans.filter((p) => p.householdId === m.householdId && p.status === "ACTIVE")
    return {
      ...m,
      household: {
        ...householdOf(m.householdId),
        budgetPlans: active.slice(0, 1),
        _count: { members: memberCount(m.householdId), budgetPlans: checkpointCount(m.householdId) },
      },
    }
  }

  const prisma = {
    householdMember: {
      findUnique: async ({ where }: { where: { householdId_userId: { householdId: string; userId: string } } }) => {
        calls.push("householdMember.findUnique")
        const { householdId, userId } = where.householdId_userId
        const found = members.find((m) => m.householdId === householdId && m.userId === userId)
        return found ? membership(found) : null
      },
      findMany: async ({ where, take }: { where: { userId: string }; take?: number }) => {
        calls.push("householdMember.findMany")
        return members.filter((m) => m.userId === where.userId).slice(0, take).map(membership)
      },
    },
    budgetPlan: {
      findFirst: async ({ where }: { where: Row & { household?: { members: { some: { userId: string } } } } }) => {
        calls.push("budgetPlan.findFirst")
        const userId = where.household?.members.some.userId
        const plan = plans.find(
          (p) =>
            (where.id === undefined || p.id === where.id) &&
            (where.householdId === undefined || p.householdId === where.householdId) &&
            p.status === where.status &&
            (userId === undefined || members.some((m) => m.householdId === p.householdId && m.userId === userId))
        )
        return plan ? withItems(plan) : null
      },
      findMany: async ({ where }: { where: { householdId: string; status: string } }) => {
        calls.push("budgetPlan.findMany")
        return plans.filter((p) => p.householdId === where.householdId && p.status === where.status).map(withItems)
      },
    },
    deposit: {
      findMany: async ({ where }: { where: { householdId: string; planId: string } }) => {
        calls.push("deposit.findMany")
        return deposits.filter((d) => d.householdId === where.householdId && d.planId === where.planId)
      },
    },
    commitment: {
      findMany: async ({ where }: { where: { householdId: string; planId: string } }) => {
        calls.push("commitment.findMany")
        return commitments.filter((c) => c.householdId === where.householdId && c.planId === where.planId)
      },
    },
  }

  return { prisma, calls, plans }
})

vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }))

import { createFathlyMcpServer } from "@/server/mcp/server"

let client: Client

async function connect(userId: string) {
  const server = createFathlyMcpServer(userId)
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  client = new Client({ name: "test", version: "1.0.0" })
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
}

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean
    content: { type: string; text: string }[]
  }
  const text = result.content[0].text
  return { isError: result.isError === true, text, data: result.isError ? null : JSON.parse(text) }
}

beforeEach(() => {
  db.calls.length = 0
})

afterEach(async () => {
  await client?.close()
})

describe("Fathly MCP server", () => {
  it("exposes only read-only tools and read-only instructions", async () => {
    await connect("solo")
    const { tools } = await client.listTools()
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "get_budget_summary",
      "get_checkpoint",
      "list_checkpoints",
      "list_commitments",
      "list_deposits",
      "list_households",
    ])
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    }
    expect(client.getInstructions()).toContain("read-only")
  })

  it("lists only the token owner's households without other members' details", async () => {
    await connect("multi")
    const { data } = await call("list_households")
    expect(data.households).toEqual([
      {
        id: "h1",
        name: "Casa",
        role: "VIEWER",
        memberCount: 2,
        checkpointCount: 1,
        activePlan: { id: "p1", name: "Plan actual", setupCompleted: true },
      },
      { id: "h2", name: "Playa", role: "EDITOR", memberCount: 1, checkpointCount: 0, activePlan: null },
    ])
  })

  it("summarizes the only household when householdId is omitted", async () => {
    await connect("solo")
    const { data } = await call("get_budget_summary")
    expect(data.household).toEqual({ id: "h1", name: "Casa", role: "OWNER" })
    expect(data.totals).toMatchObject({ monthlyDeposits: 2500, monthlyCommitments: 1250, monthlyResult: 1250, status: "surplus" })
    expect(data.categories.map((row: { category: string }) => row.category)).toEqual(["Casa", "Coche"])
  })

  it("asks for a household when the account belongs to several", async () => {
    await connect("multi")
    const ambiguous = await call("get_budget_summary")
    expect(ambiguous.isError).toBe(true)
    expect(ambiguous.text).toContain("list_households")

    const { data } = await call("list_deposits", { householdId: "h1" })
    expect(data.totals).toEqual({ activeMonthlyTotal: 2500, count: 2 })
  })

  it("never reads a household the token owner doesn't belong to", async () => {
    await connect("solo")
    for (const tool of ["get_budget_summary", "list_deposits", "list_commitments", "list_checkpoints"]) {
      const result = await call(tool, { householdId: "h3" })
      expect(result.isError).toBe(true)
    }
    const checkpoint = await call("get_checkpoint", { checkpointId: "c3" })
    expect(checkpoint.isError).toBe(true)
    expect(db.calls).not.toContain("deposit.findMany")
    expect(db.calls).not.toContain("budgetPlan.findMany")
  })

  it("reports a missing active budget instead of creating one", async () => {
    await connect("multi")
    const result = await call("get_budget_summary", { householdId: "h2" })
    expect(result.isError).toBe(true)
    expect(result.text).toContain("no active budget")
    expect(db.plans).toHaveLength(4)
  })

  it("filters expenses", async () => {
    await connect("solo")
    const { data } = await call("list_commitments", { frequency: "ANNUAL" })
    expect(data.commitments).toEqual([
      expect.objectContaining({ id: "k2", amount: 600, monthlyAmount: 50, category: "Coche" }),
    ])
  })

  it("lists checkpoints and compares one with the current budget", async () => {
    await connect("solo")
    const list = await call("list_checkpoints")
    expect(list.data.checkpoints).toEqual([
      expect.objectContaining({ id: "c1", name: "Enero", totals: expect.objectContaining({ monthlyDeposits: 2000 }) }),
    ])

    const { data } = await call("get_checkpoint", { checkpointId: "c1" })
    expect(data.checkpoint).toMatchObject({ id: "c1", deposits: [{ id: "d3", amount: 2000 }] })
    expect(data.comparisonWithCurrentBudget.monthlyDeposits).toEqual({ checkpoint: 2000, current: 2500, difference: 500 })
    expect(data.comparisonWithCurrentBudget.monthlyCommitments).toEqual({ checkpoint: 1000, current: 1250, difference: 250 })
  })

  it("rejects invalid arguments", async () => {
    await connect("solo")
    const result = await call("list_commitments", { frequency: "WEEKLY" })
    expect(result.isError).toBe(true)
  })
})
