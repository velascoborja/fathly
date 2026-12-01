import { PlanStatus } from "@prisma/client"

import { prisma } from "@/lib/prisma"

// Reads for MCP requests. They never use the session cookie and never write:
// unlike getActiveHouseholdContext, a missing active plan is reported, not created.

const itemOrder = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }]

export async function listUserHouseholds(userId: string) {
  const memberships = await prisma.householdMember.findMany({
    where: { userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: {
      household: {
        include: {
          budgetPlans: {
            where: { status: PlanStatus.ACTIVE },
            take: 1,
            orderBy: { createdAt: "asc" },
            select: { id: true, name: true, onboardingCompletedAt: true },
          },
          _count: { select: { members: true, budgetPlans: { where: { status: PlanStatus.ARCHIVED } } } },
        },
      },
    },
  })

  return memberships.map(({ role, household }) => {
    const plan = household.budgetPlans[0]
    return {
      id: household.id,
      name: household.name,
      role,
      memberCount: household._count.members,
      checkpointCount: household._count.budgetPlans,
      activePlan: plan ? { id: plan.id, name: plan.name, setupCompleted: plan.onboardingCompletedAt !== null } : null,
    }
  })
}

export type ResolvedHousehold =
  | { ok: true; household: { id: string; name: string }; role: string }
  | { ok: false; error: string }

function pickHousehold(household: { id: string; name: string }) {
  return { id: household.id, name: household.name }
}

/** The household a tool call refers to, only if the token owner is a member of it. */
export async function resolveHousehold(userId: string, householdId?: string): Promise<ResolvedHousehold> {
  if (householdId) {
    const membership = await prisma.householdMember.findUnique({
      where: { householdId_userId: { householdId, userId } },
      include: { household: { select: { id: true, name: true } } },
    })
    if (!membership) {
      return { ok: false, error: `No household ${householdId} for this account. Use list_households to see the available households.` }
    }
    return { ok: true, household: pickHousehold(membership.household), role: membership.role }
  }

  const memberships = await prisma.householdMember.findMany({
    where: { userId },
    take: 2,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: { household: { select: { id: true, name: true } } },
  })
  if (memberships.length === 0) {
    return { ok: false, error: "This account has no household yet. Open Fathly once to create one." }
  }
  if (memberships.length > 1) {
    return { ok: false, error: "This account belongs to several households. Call list_households and pass householdId." }
  }
  return { ok: true, household: pickHousehold(memberships[0].household), role: memberships[0].role }
}

export function findActivePlan(householdId: string) {
  return prisma.budgetPlan.findFirst({
    where: { householdId, status: PlanStatus.ACTIVE },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, lowMonthlyMarginBasisPoints: true, onboardingCompletedAt: true },
  })
}

export function listCheckpointPlans(householdId: string) {
  return prisma.budgetPlan.findMany({
    where: { householdId, status: PlanStatus.ARCHIVED },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: { deposits: true, commitments: { include: { parts: { orderBy: itemOrder } } } },
  })
}

/** A checkpoint of any household the token owner belongs to. */
export function findCheckpointForUser(userId: string, checkpointId: string) {
  return prisma.budgetPlan.findFirst({
    where: { id: checkpointId, status: PlanStatus.ARCHIVED, household: { members: { some: { userId } } } },
    include: {
      household: { select: { id: true, name: true } },
      deposits: { orderBy: itemOrder },
      commitments: { orderBy: itemOrder, include: { parts: { orderBy: itemOrder } } },
    },
  })
}
