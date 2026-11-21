import { CategoryExpansionContent, CategoryExpansionToggle, CollapsibleCategoryList } from "@/components/budget/collapsible-category-list"
import {
  ActivityIcon,
  AlertTriangleIcon,
  CircleDollarSignIcon,
  PlugZapIcon,
  ZapIcon,
} from "lucide-react"
import type { Commitment, Deposit } from "@prisma/client"
import { Fragment } from "react"
import type { ReactNode } from "react"

import { BudgetDialogForm } from "@/components/budget/budget-dialog-form"
import { AnnualProratedIndicator } from "@/components/budget/annual-prorated-indicator"
import { BudgetRowActions, BudgetRowContextMenu } from "@/components/budget/budget-row-actions"
import { CategoryRenameDialog } from "@/components/budget/category-rename-dialog"
import { CollapsibleCategoryGroup } from "@/components/budget/collapsible-category-group"
import { CommitmentCategoryDragProvider, CommitmentMoveStatus, DraggableCommitmentRow } from "@/components/budget/commitment-category-drag"
import { CommitmentChart } from "@/components/budget/commitment-chart"
import { ItemizedAmountIndicator } from "@/components/budget/itemized-amount-indicator"
import { CoverageProgress } from "@/components/budget/coverage-progress"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table"
import {
  calculateBudgetSummary,
  formatLowMonthlyMarginPercent,
  getCommitmentBreakdown,
  getLowMonthlyMarginCents,
  getMonthlyResultTone,
  groupCommitmentsForTable,
} from "@/lib/budget/math"
import { getCommitmentIconOption } from "@/lib/budget/commitment-icons"
import { getDepositIconOption } from "@/lib/budget/deposit-icons"
import { formatBudgetUsagePercent, formatWholeCurrency } from "@/lib/budget/format"
import { cn } from "@/lib/utils"
import type { Locale, dictionaries } from "@/lib/i18n/dictionaries"
import type { CommitmentWithParts } from "@/lib/budget/types"

type Dictionary = (typeof dictionaries)[Locale]
export type BudgetActions = {
  createDeposit: (householdId: string, data: FormData) => Promise<void>
  updateDeposit: (householdId: string, id: string, data: FormData) => Promise<void>
  deleteDeposit: (householdId: string, id: string) => Promise<void>
  createCommitment: (householdId: string, data: FormData) => Promise<void>
  updateCommitment: (householdId: string, id: string, data: FormData) => Promise<void>
  deleteCommitment: (householdId: string, id: string) => Promise<void>
  moveCommitmentCategory: (householdId: string, id: string, category: string) => Promise<void>
  renameCommitmentCategory: (householdId: string, category: string, data: FormData) => Promise<void>
}
export type BudgetViewData = {
  household: { id: string }
  plan: { lowMonthlyMarginBasisPoints: number }
  deposits: Deposit[]
  commitments: CommitmentWithParts[]
}
export function BudgetView({ data, dictionary, locale, canEdit, actions, header }: {
  data: BudgetViewData; dictionary: Dictionary; locale: Locale; canEdit: boolean
  actions: BudgetActions; header: ReactNode
}) {
  const { createCommitment } = actions
  const summary = calculateBudgetSummary(data.deposits, data.commitments)
  const outflows = getCommitmentBreakdown(data.commitments)
  const categoryOptions = getCategoryOptions(data.commitments)
  const hasData = data.deposits.length > 0 || data.commitments.length > 0

  return (
    <>
      <section className="fathly-hero flex flex-col gap-6 p-5 max-sm:-mx-4 max-sm:gap-5 max-sm:rounded-none max-sm:border-0 max-sm:px-4 max-sm:py-0 max-sm:shadow-none max-sm:[background:transparent] md:p-6">
        {header}
        {!canEdit ? <p className="text-sm text-muted-foreground" role="status">{dictionary.sharing.readOnly}</p> : null}

        <MonthlySnapshot
          dictionary={dictionary}
          hasData={hasData}
          locale={locale}
          lowMonthlyMarginBasisPoints={data.plan.lowMonthlyMarginBasisPoints}
          summary={summary}
        />

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(280px,0.85fr)_minmax(520px,1.55fr)]">
          <div className="flex flex-col gap-4">
            <IncomePanel actions={actions} householdId={data.household.id} canEdit={canEdit} deposits={data.deposits} dictionary={dictionary} locale={locale} />

            <Card className="fathly-card">
              <CardHeader>
                <CardTitle className="text-2xl">{dictionary.dashboard.breakdown}</CardTitle>
                <CardDescription>{dictionary.dashboard.liveUpdateHint}</CardDescription>
              </CardHeader>
              <CardContent>
                <CommitmentChart
                  data={outflows.map((outflow) => ({
                    amountCents: outflow.monthlyAmountCents,
                    id: outflow.id,
                    icon: outflow.icon,
                    name: outflow.name,
                  }))}
                  labels={{
                    noData: dictionary.dashboard.noChartData,
                    showLess: dictionary.dashboard.showLess,
                    showMore: dictionary.dashboard.showMore,
                  }}
                  locale={locale}
                  loadingLabels={dictionary.loading}
                  wholeCurrency
                />
              </CardContent>
            </Card>
          </div>

          <CollapsibleCategoryList
            categories={groupCommitmentsForTable(outflows).map((group) => group.category)}
            collapseAllLabel={dictionary.actions.collapseAllCategories}
            expandAllLabel={dictionary.actions.expandAllCategories}
          >
            <Card className="fathly-card border-destructive/35 max-lg:order-first">
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-2xl">
                      <ActivityIcon className="size-5 text-destructive" />
                      {dictionary.dashboard.monthOutflows}
                    </CardTitle>
                    <CardDescription>{dictionary.dashboard.outflowsBody}</CardDescription>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <CategoryExpansionToggle />
                    {canEdit ? <BudgetDialogForm
                      action={createCommitment.bind(null, data.household.id)}
                      categoryOptions={categoryOptions}
                      dictionary={dictionary}
                      kind="commitment"
                    /> : null}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="max-sm:px-2">
                <OutflowTable actions={actions} householdId={data.household.id} canEdit={canEdit} commitments={outflows} categoryOptions={categoryOptions} dictionary={dictionary} locale={locale} />
              </CardContent>
            </Card>
          </CollapsibleCategoryList>
        </div>
      </section>

      {!hasData && (
        <Card className="fathly-card fathly-alert">
          <CardContent className="p-6">
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{dictionary.dashboard.emptyTitle}</EmptyTitle>
                <EmptyDescription>{dictionary.dashboard.emptyBody}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          </CardContent>
        </Card>
      )}
    </>
  )
}

function getCategoryOptions(commitments: Pick<Commitment, "category">[]) {
  return Array.from(new Set(commitments.map((commitment) => commitment.category).filter(Boolean))).sort((a, b) =>
    a.localeCompare(b)
  )
}

function MonthlySnapshot({
  dictionary,
  hasData,
  locale,
  lowMonthlyMarginBasisPoints,
  summary,
}: {
  dictionary: Dictionary
  hasData: boolean
  locale: Locale
  lowMonthlyMarginBasisPoints: number
  summary: ReturnType<typeof calculateBudgetSummary>
}) {
  const resultTone = hasData ? getMonthlyResultTone({ ...summary, lowMonthlyMarginBasisPoints }) : "surplus"
  const short = resultTone === "shortfall"
  const resultAmount = hasData
    ? `${short ? "-" : "+"}${formatWholeCurrency(Math.abs(summary.coverageCents), locale)}`
    : formatWholeCurrency(0, locale)
  const resultDescription = !hasData
    ? dictionary.dashboard.monthlyResultEmpty
    : short
      ? dictionary.dashboard.monthlyResultShortfall
      : dictionary.dashboard.monthlyResultSurplus

  const cardToneClass =
    resultTone === "shortfall"
      ? "fathly-alert"
      : resultTone === "warning"
        ? "border-warning/50 bg-[#fff6ed]"
        : "border-secondary/50 bg-[#f1feff]"
  const resultTextClass =
    resultTone === "shortfall" ? "text-destructive" : resultTone === "warning" ? "text-warning" : "text-success"
  const lowMarginPercent = formatLowMonthlyMarginPercent(lowMonthlyMarginBasisPoints)
  const lowMarginAmount = formatWholeCurrency(
    getLowMonthlyMarginCents(summary.monthlyDepositsCents, lowMonthlyMarginBasisPoints),
    locale
  )

  return (
    <Card className={`fathly-card ${cardToneClass}`}>
      <CardContent className="grid gap-6 p-6 lg:grid-cols-3 lg:items-center">
        <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
          <SnapshotMetric
            label={dictionary.dashboard.deposits}
            tone="income"
            value={formatWholeCurrency(summary.monthlyDepositsCents, locale)}
          />
          <SnapshotMetric
            label={dictionary.dashboard.monthOutflows}
            tone="expense"
            value={formatWholeCurrency(summary.monthlyCommitmentsCents, locale)}
          />
        </div>

        <div className="border-y border-border py-5 text-center lg:border-x lg:border-y-0 lg:px-8 lg:py-0">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">{dictionary.dashboard.monthlyResult}</p>
          <p className={`mt-2 font-mono text-5xl font-bold leading-none md:text-6xl ${resultTextClass}`}>
            {resultAmount}
          </p>
          <p className="mx-auto mt-3 max-w-48 text-sm font-medium leading-5 text-muted-foreground">{resultDescription}</p>
          {resultTone === "warning" && (
            <p className="mx-auto mt-2 w-fit rounded-full border border-warning/30 bg-warning/10 px-3 py-1 text-xs font-bold text-warning">
              {dictionary.dashboard.monthlyResultLowMargin} {lowMarginPercent}: {lowMarginAmount}
            </p>
          )}
        </div>

        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {resultTone === "shortfall" ? (
              <AlertTriangleIcon className="size-5 text-destructive" />
            ) : resultTone === "warning" ? (
              <AlertTriangleIcon className="size-5 text-warning" />
            ) : (
              <ZapIcon className="size-5 text-primary" />
            )}
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-muted-foreground">{dictionary.dashboard.coverage}</p>
          </div>
          <div className="flex items-end gap-2">
            <span
              className={`font-mono text-3xl font-bold ${resultTone === "shortfall" ? "text-destructive" : resultTone === "warning" ? "text-warning" : "text-primary"}`}
            >
              {formatBudgetUsagePercent(summary.coverageRatio, locale)}
            </span>
            <span className="pb-1 text-sm text-muted-foreground">{dictionary.dashboard.covered}</span>
          </div>
          <CoverageProgress
            lowMonthlyMarginBasisPoints={lowMonthlyMarginBasisPoints}
            markerLabel={dictionary.dashboard.coverageMarginMarker}
            markerShortLabel={dictionary.dashboard.monthlyResultLowMargin}
            tone={resultTone}
            value={summary.coverageRatio * 100}
          />
        </div>
      </CardContent>
    </Card>
  )
}

function SnapshotMetric({
  label,
  tone = "income",
  value,
}: {
  label: string
  tone?: "income" | "expense"
  value: string
}) {
  const Icon = tone === "expense" ? ActivityIcon : PlugZapIcon

  return (
    <div className="flex items-center gap-4">
      <span
        className={`flex size-12 shrink-0 items-center justify-center rounded-full ${
          tone === "expense" ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success"
        }`}
      >
        <Icon className="size-5" />
      </span>
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground md:text-sm">{label}</p>
        <p className={`mt-1 font-mono text-3xl font-bold md:text-4xl ${tone === "expense" ? "text-destructive" : "text-success"}`}>
          {value}
        </p>
      </div>
    </div>
  )
}

function IncomePanel({
  actions,
  deposits,
  dictionary,
  householdId,
  canEdit,
  locale,
}: {
  actions: BudgetActions
  deposits: Deposit[]
  dictionary: Dictionary
  householdId: string
  canEdit: boolean
  locale: Locale
}) {
  const totalCents = deposits
    .filter((deposit) => deposit.status === "ACTIVE")
    .reduce((sum, deposit) => sum + deposit.amountCents, 0)
  const sortedDeposits = deposits.toSorted((a, b) => b.amountCents - a.amountCents)

  const { createDeposit, updateDeposit, deleteDeposit } = actions

  return (
    <Card className="fathly-card border-success/35">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-2xl">
              <CircleDollarSignIcon className="size-5 text-success" />
              {dictionary.nav.deposits}
            </CardTitle>
            <CardDescription>{dictionary.dashboard.incomeBody}</CardDescription>
          </div>
          {canEdit ? <BudgetDialogForm action={createDeposit.bind(null, householdId)} dictionary={dictionary} kind="deposit" /> : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          {deposits.length === 0 ? (
            <p className="py-3 text-sm text-muted-foreground">{dictionary.dashboard.emptyBody}</p>
          ) : (
            sortedDeposits.map((deposit, depositIndex) => (
              <BudgetRowContextMenu
                readOnly={!canEdit}
                deleteAction={deleteDeposit.bind(null, householdId, deposit.id)}
                dictionary={dictionary}
                item={deposit}
                key={deposit.id}
                kind="deposit"
                updateAction={updateDeposit.bind(null, householdId, deposit.id)}
              >
                <div className={depositIndex === sortedDeposits.length - 1 ? "border-b-0" : "border-b border-border"}>
                  <div className="grid grid-cols-[1fr_auto_auto] items-center gap-3 -mx-2 rounded-xl px-2 py-3 transition-colors hover:bg-muted/35">
                    <DepositName deposit={deposit} />
                    <p className="font-mono font-semibold">{formatWholeCurrency(deposit.amountCents, locale)}</p>
                    <BudgetRowActions
                      readOnly={!canEdit}
                      deleteAction={deleteDeposit.bind(null, householdId, deposit.id)}
                      dictionary={dictionary}
                      item={deposit}
                      kind="deposit"
                      updateAction={updateDeposit.bind(null, householdId, deposit.id)}
                    />
                  </div>
                </div>
              </BudgetRowContextMenu>
            ))
          )}
        </div>
        <div className="ml-auto flex w-fit items-center gap-4 rounded-2xl border border-success/20 bg-success/10 px-5 py-2">
          <span className="font-semibold">{dictionary.dashboard.incomeTotal}</span>
          <span className="font-mono text-lg font-bold text-success">{formatWholeCurrency(totalCents, locale)}</span>
        </div>
      </CardContent>
    </Card>
  )
}

function OutflowTable({
  actions,
  categoryOptions,
  commitments,
  dictionary,
  householdId,
  canEdit,
  locale,
}: {
  actions: BudgetActions
  categoryOptions: string[]
  commitments: (CommitmentWithParts & { monthlyAmountCents: number })[]
  dictionary: Dictionary
  householdId: string
  canEdit: boolean
  locale: Locale
}) {
  const categoryGroups = groupCommitmentsForTable(commitments)

  const { moveCommitmentCategory, renameCommitmentCategory, updateCommitment, deleteCommitment } = actions

  return (
    <CommitmentCategoryDragProvider
      canEdit={canEdit}
      labels={{
        moveCommitmentHint: dictionary.actions.moveCommitmentHint,
        movingCommitment: dictionary.actions.movingCommitment,
        movingCommitmentTo: dictionary.actions.movingCommitmentTo,
        commitmentMoved: dictionary.actions.commitmentMoved,
        moveCommitmentError: dictionary.actions.moveCommitmentError,
      }}
      moveAction={moveCommitmentCategory.bind(null, householdId)}
    >
      <CategoryExpansionContent>
        <Table className="table-fixed">
          <colgroup>
            <col />
            <col className="w-28 max-sm:w-18" />
            <col className="w-9" />
          </colgroup>
          <TableBody>
            {commitments.length === 0 ? (
              <TableRow>
                <TableCell className="text-muted-foreground" colSpan={3}>
                  {dictionary.dashboard.emptyBody}
                </TableCell>
              </TableRow>
            ) : (
              categoryGroups.map((group, index) => (
                <Fragment key={group.category}>
                  {index > 0 && (
                    <TableRow className="fathly-row-hover-transparent border-0">
                      <TableCell colSpan={3} className="h-4 p-0" />
                    </TableRow>
                  )}
                  <CollapsibleCategoryGroup
                    acceptCommitmentDrop
                    actionColumn
                    category={group.category}
                    categoryAction={
                      canEdit ? <CategoryRenameDialog
                        action={renameCommitmentCategory.bind(null, householdId, group.category)}
                        category={group.category}
                        dictionary={dictionary}
                      /> : null
                    }
                    collapseLabel={dictionary.actions.collapseCategory}
                    expandLabel={dictionary.actions.expandCategory}
                    fixedTableLayout
                    total={formatWholeCurrency(group.totalCents, locale)}
                    totalClassName="text-destructive"
                    totalLabel={dictionary.dashboard.categoryTotal}
                  >
                    {group.commitments.map((commitment, commitmentIndex) => (
                      <BudgetRowContextMenu
                        readOnly={!canEdit}
                        deleteAction={deleteCommitment.bind(null, householdId, commitment.id)}
                        categoryOptions={categoryOptions}
                        dictionary={dictionary}
                        item={commitment}
                        key={commitment.id}
                        kind="commitment"
                        updateAction={updateCommitment.bind(null, householdId, commitment.id)}
                      >
                        <DraggableCommitmentRow
                          category={commitment.category}
                          commitmentId={commitment.id}
                          className={cn("hover:[&>td]:bg-muted/35", commitmentIndex === group.commitments.length - 1 ? "border-b-0" : undefined)}
                        >
                          <TableCell className="min-w-0 overflow-hidden pl-6 font-medium max-sm:pl-2">
                            <span className="flex min-w-0 items-center gap-2">
                              <CommitmentName commitment={commitment} dictionary={dictionary} />
                              <CommitmentMoveStatus commitmentId={commitment.id} />
                            </span>
                          </TableCell>
                          <TableCell className="w-28 pr-1 text-right font-mono font-semibold whitespace-nowrap max-sm:w-18 max-sm:text-sm">
                            {formatWholeCurrency(commitment.monthlyAmountCents, locale)}
                          </TableCell>
                          <TableCell className="w-9 p-0 text-right">
                            <BudgetRowActions
                              readOnly={!canEdit}
                              deleteAction={deleteCommitment.bind(null, householdId, commitment.id)}
                              categoryOptions={categoryOptions}
                              dictionary={dictionary}
                              item={commitment}
                              kind="commitment"
                              updateAction={updateCommitment.bind(null, householdId, commitment.id)}
                            />
                          </TableCell>
                        </DraggableCommitmentRow>
                      </BudgetRowContextMenu>
                    ))}
                  </CollapsibleCategoryGroup>
                </Fragment>
              ))
            )}
          </TableBody>
        </Table>
      </CategoryExpansionContent>
    </CommitmentCategoryDragProvider>
  )
}

function CommitmentName({
  commitment,
  dictionary,
}: {
  commitment: Pick<Commitment, "amountMode" | "frequency" | "icon" | "name">
  dictionary: Dictionary
}) {
  const option = getCommitmentIconOption(commitment.icon)
  const Icon = option.icon

  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className={`flex size-8 shrink-0 items-center justify-center rounded-full ${option.swatch}`}>
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate">{commitment.name}</span>
        <AnnualProratedIndicator
          accessibleLabel={dictionary.forms.annualProratedIndicator}
          frequency={commitment.frequency}
          label={dictionary.forms.annual}
        />
        <ItemizedAmountIndicator
          accessibleLabel={dictionary.forms.itemizedAmountIndicator}
          amountMode={commitment.amountMode}
          label={dictionary.forms.itemized}
        />
      </span>
    </span>
  )
}

function DepositName({ deposit }: { deposit: Pick<Deposit, "icon" | "name" | "notes"> }) {
  const option = getDepositIconOption(deposit.icon)
  const Icon = option.icon

  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className={`flex size-8 shrink-0 items-center justify-center rounded-full ${option.swatch}`}>
        <Icon className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block truncate font-medium">{deposit.name}</span>
        {deposit.notes && <span className="block truncate text-sm text-muted-foreground">{deposit.notes}</span>}
      </span>
    </span>
  )
}
