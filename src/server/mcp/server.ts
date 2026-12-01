import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"

import {
  compareBudgets,
  describeBudget,
  describeBudgetTotals,
  describeCommitment,
  describeCommitmentList,
  describeDeposit,
  describeDepositList,
} from "@/lib/mcp/tool-data"
import { getBudgetItems } from "@/server/budget-queries"
import {
  findActivePlan,
  findCheckpointForUser,
  listCheckpointPlans,
  listUserHouseholds,
  resolveHousehold,
} from "@/server/mcp/households"

export const MCP_SERVER_INSTRUCTIONS = [
  "Fathly is a household budgeting app: it checks whether the monthly deposits into a shared account cover the household's shared expenses.",
  "Every tool is read-only and scoped to the households the access token's owner belongs to.",
  "Amounts are euros (EUR) with 2 decimals. Ratios are fractions: 0.25 means 25%.",
  "Deposits are monthly contributions to the shared account. Commitments are expenses, either MONTHLY or ANNUAL; an annual expense counts as amount / 12 per month (monthlyAmount).",
  "ITEMIZED commitments are the sum of their parts. Only ACTIVE items count toward totals; PAUSED items are listed but excluded.",
  "monthlyResult = monthlyDeposits - monthlyCommitments. status is shortfall when it is negative, low_margin when it is at or below the plan's low monthly margin (a share of the deposits), and surplus otherwise.",
  "Checkpoints are frozen snapshots of a household's budget, used to compare against the current budget.",
  "When the user belongs to several households, call list_households first and pass householdId.",
].join(" ")

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const

const idSchema = z.string().trim().min(1).max(64)
const householdIdSchema = idSchema
  .optional()
  .describe("Household id from list_households. Optional when the account belongs to a single household.")
const statusSchema = z.enum(["ACTIVE", "PAUSED"]).optional()

export function json(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] }
}

export function toolError(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] }
}

async function loadActiveBudget(userId: string, householdId?: string) {
  const resolved = await resolveHousehold(userId, householdId)
  if (!resolved.ok) return resolved
  const plan = await findActivePlan(resolved.household.id)
  if (!plan) {
    return {
      ok: false as const,
      error: `Household "${resolved.household.name}" has no active budget yet. Open it once in Fathly to set it up.`,
    }
  }
  const items = await getBudgetItems(resolved.household.id, plan.id)
  return { ok: true as const, household: { ...resolved.household, role: resolved.role }, plan, ...items }
}

function describePlan(plan: { id: string; name: string; onboardingCompletedAt: Date | null }) {
  return { id: plan.id, name: plan.name, setupCompleted: plan.onboardingCompletedAt !== null }
}

/** Every tool is read-only: this server never writes budget data. */
export function createFathlyMcpServer(userId: string) {
  const server = new McpServer({ name: "fathly", version: "1.0.0" }, { instructions: MCP_SERVER_INSTRUCTIONS })

  server.registerTool(
    "list_households",
    {
      title: "List households",
      description: "List the households the user belongs to, with their role, active budget and number of checkpoints.",
      annotations: READ_ONLY,
    },
    async () => json({ households: await listUserHouseholds(userId) })
  )

  server.registerTool(
    "get_budget_summary",
    {
      title: "Get budget summary",
      description:
        "Monthly overview of a household's current budget: deposits, expenses, the monthly share of annual expenses, monthly result, share of the budget used, status, low monthly margin and totals per category.",
      inputSchema: { householdId: householdIdSchema },
      annotations: READ_ONLY,
    },
    async ({ householdId }) => {
      const budget = await loadActiveBudget(userId, householdId)
      if (!budget.ok) return toolError(budget.error)
      return json({
        household: budget.household,
        plan: describePlan(budget.plan),
        ...describeBudget(budget.deposits, budget.commitments, budget.plan.lowMonthlyMarginBasisPoints),
      })
    }
  )

  server.registerTool(
    "list_deposits",
    {
      title: "List deposits",
      description: "List the monthly deposits into the household's shared account, with the total of the active ones.",
      inputSchema: { householdId: householdIdSchema, status: statusSchema },
      annotations: READ_ONLY,
    },
    async ({ householdId, status }) => {
      const budget = await loadActiveBudget(userId, householdId)
      if (!budget.ok) return toolError(budget.error)
      return json({ household: budget.household, filter: { status }, ...describeDepositList(budget.deposits, status) })
    }
  )

  server.registerTool(
    "list_commitments",
    {
      title: "List expenses",
      description:
        "List the household's expenses (commitments) with their amount, monthly amount, frequency, parts and notes, optionally filtered by category, frequency, status or text. Returns the monthly total of the active matches.",
      inputSchema: {
        householdId: householdIdSchema,
        category: z.string().trim().min(1).max(100).optional().describe("Exact category name, case and accent insensitive"),
        frequency: z.enum(["MONTHLY", "ANNUAL"]).optional(),
        status: statusSchema,
        search: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .optional()
          .describe("Text contained in the expense name, category or part names"),
      },
      annotations: READ_ONLY,
    },
    async ({ householdId, ...filter }) => {
      const budget = await loadActiveBudget(userId, householdId)
      if (!budget.ok) return toolError(budget.error)
      return json({ household: budget.household, filter, ...describeCommitmentList(budget.commitments, filter) })
    }
  )

  server.registerTool(
    "list_checkpoints",
    {
      title: "List checkpoints",
      description: "List the household's checkpoints (saved snapshots of the budget), newest first, with their monthly totals.",
      inputSchema: { householdId: householdIdSchema },
      annotations: READ_ONLY,
    },
    async ({ householdId }) => {
      const resolved = await resolveHousehold(userId, householdId)
      if (!resolved.ok) return toolError(resolved.error)
      const checkpoints = await listCheckpointPlans(resolved.household.id)
      return json({
        household: { ...resolved.household, role: resolved.role },
        checkpoints: checkpoints.map((checkpoint) => ({
          id: checkpoint.id,
          name: checkpoint.name,
          createdAt: checkpoint.createdAt.toISOString(),
          totals: describeBudgetTotals(checkpoint.deposits, checkpoint.commitments, checkpoint.lowMonthlyMarginBasisPoints),
        })),
      })
    }
  )

  server.registerTool(
    "get_checkpoint",
    {
      title: "Get checkpoint",
      description:
        "Full detail of one checkpoint (its deposits, expenses and totals) and how the current budget differs from it.",
      inputSchema: { checkpointId: idSchema.describe("Checkpoint id from list_checkpoints") },
      annotations: READ_ONLY,
    },
    async ({ checkpointId }) => {
      const checkpoint = await findCheckpointForUser(userId, checkpointId)
      if (!checkpoint) return toolError(`No checkpoint ${checkpointId}. Use list_checkpoints to see the available checkpoints.`)
      const current = await loadActiveBudget(userId, checkpoint.household.id)
      return json({
        household: { id: checkpoint.household.id, name: checkpoint.household.name },
        checkpoint: {
          id: checkpoint.id,
          name: checkpoint.name,
          createdAt: checkpoint.createdAt.toISOString(),
          ...describeBudget(checkpoint.deposits, checkpoint.commitments, checkpoint.lowMonthlyMarginBasisPoints),
          deposits: checkpoint.deposits.map(describeDeposit),
          commitments: checkpoint.commitments.map(describeCommitment),
        },
        comparisonWithCurrentBudget: current.ok ? compareBudgets(checkpoint, current) : null,
      })
    }
  )

  return server
}
