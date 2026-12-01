import type { Deposit } from "@prisma/client"

import {
  calculateBudgetSummary,
  commitmentAmountCents,
  getLowMonthlyMarginCents,
  getMonthlyResultTone,
  groupCommitmentsByCategory,
  monthlyAmountCents,
} from "@/lib/budget/math"
import type { CommitmentWithParts } from "@/lib/budget/types"

// Pure shaping of budget data for MCP tool results. Every computation runs in
// cents with the shared budget helpers; amounts are converted to euros only here.

export type McpDeposit = Pick<Deposit, "id" | "name" | "amountCents" | "status" | "notes">
export type McpCommitment = Pick<
  CommitmentWithParts,
  "id" | "name" | "category" | "frequency" | "amountMode" | "amountCents" | "status" | "notes"
> & { parts: { name: string; amountCents: number }[] }

export type McpCommitmentFilter = {
  category?: string
  frequency?: "MONTHLY" | "ANNUAL"
  status?: "ACTIVE" | "PAUSED"
  search?: string
}

export function centsToEuros(cents: number) {
  return Math.round(cents) / 100
}

function ratio(value: number) {
  return Number(value.toFixed(4))
}

/** Case- and accent-insensitive form used to match names. */
export function normalizeMcpText(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es-ES").trim()
}

export function describeDeposit(deposit: McpDeposit) {
  return {
    id: deposit.id,
    name: deposit.name,
    amount: centsToEuros(deposit.amountCents),
    status: deposit.status,
    notes: deposit.notes ?? null,
  }
}

export function describeCommitment(commitment: McpCommitment) {
  return {
    id: commitment.id,
    name: commitment.name,
    category: commitment.category,
    frequency: commitment.frequency,
    amountMode: commitment.amountMode,
    amount: centsToEuros(commitmentAmountCents(commitment)),
    monthlyAmount: centsToEuros(monthlyAmountCents(commitment)),
    parts:
      commitment.amountMode === "ITEMIZED"
        ? commitment.parts.map((part) => ({ name: part.name, amount: centsToEuros(part.amountCents) }))
        : [],
    status: commitment.status,
    notes: commitment.notes ?? null,
  }
}

const MCP_STATUS = { surplus: "surplus", warning: "low_margin", shortfall: "shortfall" } as const

export function describeBudgetTotals(
  deposits: McpDeposit[],
  commitments: McpCommitment[],
  lowMonthlyMarginBasisPoints: number
) {
  const summary = calculateBudgetSummary(deposits, commitments)
  const tone = getMonthlyResultTone({ ...summary, lowMonthlyMarginBasisPoints })
  return {
    monthlyDeposits: centsToEuros(summary.monthlyDepositsCents),
    monthlyCommitments: centsToEuros(summary.monthlyCommitmentsCents),
    annualCommitmentsPerMonth: centsToEuros(summary.annualProratedCents),
    monthlyResult: centsToEuros(summary.coverageCents),
    budgetUsedRatio:
      summary.monthlyDepositsCents === 0
        ? null
        : ratio(summary.monthlyCommitmentsCents / summary.monthlyDepositsCents),
    status: MCP_STATUS[tone],
    lowMonthlyMargin: {
      ratio: ratio(lowMonthlyMarginBasisPoints / 10_000),
      amount: centsToEuros(getLowMonthlyMarginCents(summary.monthlyDepositsCents, lowMonthlyMarginBasisPoints)),
    },
  }
}

export function describeCategories(commitments: McpCommitment[]) {
  const totals = groupCommitmentsByCategory(commitments)
  const monthlyTotal = Object.values(totals).reduce((sum, cents) => sum + cents, 0)
  return Object.entries(totals)
    .map(([category, cents]) => ({
      category,
      monthlyTotal: centsToEuros(cents),
      share: monthlyTotal === 0 ? 0 : ratio(cents / monthlyTotal),
      count: commitments.filter((item) => item.status === "ACTIVE" && item.category === category).length,
    }))
    .sort((a, b) => b.monthlyTotal - a.monthlyTotal || a.category.localeCompare(b.category))
}

function countByStatus(items: { status: string }[]) {
  return {
    active: items.filter((item) => item.status === "ACTIVE").length,
    paused: items.filter((item) => item.status !== "ACTIVE").length,
  }
}

export function describeBudget(
  deposits: McpDeposit[],
  commitments: McpCommitment[],
  lowMonthlyMarginBasisPoints: number
) {
  return {
    totals: describeBudgetTotals(deposits, commitments, lowMonthlyMarginBasisPoints),
    counts: { deposits: countByStatus(deposits), commitments: countByStatus(commitments) },
    categories: describeCategories(commitments),
  }
}

export function describeDepositList(deposits: McpDeposit[], status?: "ACTIVE" | "PAUSED") {
  const listed = deposits.filter((deposit) => status === undefined || deposit.status === status)
  const activeCents = listed.filter((d) => d.status === "ACTIVE").reduce((sum, d) => sum + d.amountCents, 0)
  return {
    totals: { activeMonthlyTotal: centsToEuros(activeCents), count: listed.length },
    deposits: listed.map(describeDeposit),
  }
}

export function filterCommitments(commitments: McpCommitment[], filter: McpCommitmentFilter = {}) {
  const category = filter.category ? normalizeMcpText(filter.category) : null
  const search = filter.search ? normalizeMcpText(filter.search) : null
  return commitments
    .filter((item) => category === null || normalizeMcpText(item.category) === category)
    .filter((item) => filter.frequency === undefined || item.frequency === filter.frequency)
    .filter((item) => filter.status === undefined || item.status === filter.status)
    .filter(
      (item) =>
        search === null ||
        normalizeMcpText(item.name).includes(search) ||
        normalizeMcpText(item.category).includes(search) ||
        item.parts.some((part) => normalizeMcpText(part.name).includes(search))
    )
}

export function describeCommitmentList(commitments: McpCommitment[], filter: McpCommitmentFilter = {}) {
  const listed = filterCommitments(commitments, filter)
  const activeCents = listed
    .filter((item) => item.status === "ACTIVE")
    .reduce((sum, item) => sum + monthlyAmountCents(item), 0)
  return {
    totals: { activeMonthlyTotal: centsToEuros(activeCents), count: listed.length },
    commitments: listed.map(describeCommitment),
  }
}

function difference(checkpointCents: number, currentCents: number) {
  return {
    checkpoint: centsToEuros(checkpointCents),
    current: centsToEuros(currentCents),
    difference: centsToEuros(currentCents - checkpointCents),
  }
}

/** How the current budget differs from a checkpoint, as the checkpoint page shows it. */
export function compareBudgets(
  checkpoint: { deposits: McpDeposit[]; commitments: McpCommitment[] },
  current: { deposits: McpDeposit[]; commitments: McpCommitment[] }
) {
  const before = calculateBudgetSummary(checkpoint.deposits, checkpoint.commitments)
  const after = calculateBudgetSummary(current.deposits, current.commitments)
  const beforeCategories = groupCommitmentsByCategory(checkpoint.commitments)
  const afterCategories = groupCommitmentsByCategory(current.commitments)
  const categories = [...new Set([...Object.keys(beforeCategories), ...Object.keys(afterCategories)])]
    .map((category) => ({ category, ...difference(beforeCategories[category] ?? 0, afterCategories[category] ?? 0) }))
    .filter((row) => row.difference !== 0)
    .sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference) || a.category.localeCompare(b.category))
  return {
    monthlyDeposits: difference(before.monthlyDepositsCents, after.monthlyDepositsCents),
    monthlyCommitments: difference(before.monthlyCommitmentsCents, after.monthlyCommitmentsCents),
    monthlyResult: difference(before.coverageCents, after.coverageCents),
    changedCategories: categories,
  }
}
