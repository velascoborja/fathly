import { prisma } from "@/lib/prisma"

// Session-independent reads shared by the app and the MCP server. Callers must
// check household membership before using them.
const itemOrder = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }]

export function getBudgetItems(householdId: string, planId: string) {
  return Promise.all([
    prisma.deposit.findMany({ where: { householdId, planId }, orderBy: itemOrder }),
    prisma.commitment.findMany({
      where: { householdId, planId },
      orderBy: itemOrder,
      include: { parts: { orderBy: itemOrder } },
    }),
  ]).then(([deposits, commitments]) => ({ deposits, commitments }))
}
