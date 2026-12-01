import { describe, expect, it } from "vitest"

import {
  centsToEuros,
  compareBudgets,
  describeBudget,
  describeCommitment,
  describeCommitmentList,
  describeDepositList,
  type McpCommitment,
  type McpDeposit,
} from "@/lib/mcp/tool-data"

function deposit(id: string, amountCents: number, status: "ACTIVE" | "PAUSED" = "ACTIVE"): McpDeposit {
  return { id, name: `Deposit ${id}`, amountCents, status, notes: null }
}

function commitment(
  id: string,
  values: Partial<McpCommitment> & { amountCents: number | null }
): McpCommitment {
  return {
    id,
    name: `Expense ${id}`,
    category: "Casa",
    frequency: "MONTHLY",
    amountMode: "FIXED",
    status: "ACTIVE",
    notes: null,
    parts: [],
    ...values,
  }
}

const deposits = [deposit("d1", 150_000), deposit("d2", 100_000), deposit("d3", 50_000, "PAUSED")]
const commitments = [
  commitment("rent", { name: "Alquiler", amountCents: 120_000 }),
  commitment("insurance", { name: "Seguro", category: "Coche", frequency: "ANNUAL", amountCents: 60_001 }),
  commitment("food", {
    name: "Compra",
    category: "Alimentación",
    amountMode: "ITEMIZED",
    amountCents: null,
    parts: [
      { name: "Supermercado", amountCents: 40_000 },
      { name: "Frutería", amountCents: 5_050 },
    ],
  }),
  commitment("gym", { name: "Gimnasio", category: "Ocio", amountCents: 4_000, status: "PAUSED" }),
]

describe("MCP tool data", () => {
  it("converts cents to euros", () => {
    expect(centsToEuros(12_345)).toBe(123.45)
    expect(centsToEuros(-5)).toBe(-0.05)
  })

  it("describes amounts, prorated annual expenses and itemized parts in euros", () => {
    expect(describeCommitment(commitments[1])).toMatchObject({ amount: 600.01, monthlyAmount: 50, frequency: "ANNUAL" })
    expect(describeCommitment(commitments[2])).toMatchObject({
      amount: 450.5,
      monthlyAmount: 450.5,
      parts: [
        { name: "Supermercado", amount: 400 },
        { name: "Frutería", amount: 50.5 },
      ],
    })
    expect(describeCommitment(commitments[0]).parts).toEqual([])
  })

  it("summarizes the budget with only active items, as the dashboard does", () => {
    const budget = describeBudget(deposits, commitments, 500)
    expect(budget.totals).toEqual({
      monthlyDeposits: 2500,
      monthlyCommitments: 1700.5,
      annualCommitmentsPerMonth: 50,
      monthlyResult: 799.5,
      budgetUsedRatio: 0.6802,
      status: "surplus",
      lowMonthlyMargin: { ratio: 0.05, amount: 125 },
    })
    expect(budget.counts).toEqual({ deposits: { active: 2, paused: 1 }, commitments: { active: 3, paused: 1 } })
    expect(budget.categories.map((row) => row.category)).toEqual(["Casa", "Alimentación", "Coche"])
    expect(budget.categories[0]).toEqual({ category: "Casa", monthlyTotal: 1200, share: 0.7057, count: 1 })
  })

  it("reports low margin and shortfall statuses", () => {
    expect(describeBudget([deposit("d", 100_000)], [commitment("c", { amountCents: 96_000 })], 500).totals.status).toBe(
      "low_margin"
    )
    const shortfall = describeBudget([], [commitment("c", { amountCents: 1_000 })], 500).totals
    expect(shortfall).toMatchObject({ status: "shortfall", monthlyResult: -10, budgetUsedRatio: null })
  })

  it("lists deposits with the total of the active ones", () => {
    expect(describeDepositList(deposits).totals).toEqual({ activeMonthlyTotal: 2500, count: 3 })
    expect(describeDepositList(deposits, "PAUSED")).toMatchObject({
      totals: { activeMonthlyTotal: 0, count: 1 },
      deposits: [{ id: "d3", amount: 500, status: "PAUSED" }],
    })
  })

  it("filters expenses by category, frequency, status and accent-insensitive text", () => {
    const ids = (filter: Parameters<typeof describeCommitmentList>[1]) =>
      describeCommitmentList(commitments, filter).commitments.map((item) => item.id)
    expect(ids({ category: "alimentacion" })).toEqual(["food"])
    expect(ids({ frequency: "ANNUAL" })).toEqual(["insurance"])
    expect(ids({ status: "PAUSED" })).toEqual(["gym"])
    expect(ids({ search: "fruteria" })).toEqual(["food"])
    expect(ids({ search: "COCHE" })).toEqual(["insurance"])
    expect(describeCommitmentList(commitments).totals).toEqual({ activeMonthlyTotal: 1700.5, count: 4 })
  })

  it("compares a checkpoint with the current budget", () => {
    const comparison = compareBudgets(
      { deposits: [deposit("d1", 200_000)], commitments: [commitment("rent", { amountCents: 100_000 })] },
      { deposits, commitments }
    )
    expect(comparison.monthlyDeposits).toEqual({ checkpoint: 2000, current: 2500, difference: 500 })
    expect(comparison.monthlyCommitments).toEqual({ checkpoint: 1000, current: 1700.5, difference: 700.5 })
    expect(comparison.monthlyResult).toEqual({ checkpoint: 1000, current: 799.5, difference: -200.5 })
    expect(comparison.changedCategories.map((row) => [row.category, row.difference])).toEqual([
      ["Alimentación", 450.5],
      ["Casa", 200],
      ["Coche", 50],
    ])
  })
})
