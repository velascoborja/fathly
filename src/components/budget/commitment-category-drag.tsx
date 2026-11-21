"use client"

import {
  createContext,
  useContext,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ComponentProps,
  type DragEvent,
  type ReactNode,
} from "react"
import { ArrowRightIcon, Loader2Icon } from "lucide-react"
import { toast } from "sonner"

import { TableRow } from "@/components/ui/table"
import type { Locale, dictionaries } from "@/lib/i18n/dictionaries"
import { cn } from "@/lib/utils"

const desktopPointerQuery = "(hover: hover) and (pointer: fine)"
const dragType = "application/x-fathly-commitment"
const interactiveSelector = "button, a, input, select, textarea, [role='button'], [role='menuitem'], [contenteditable='true']"

function subscribePointer(onChange: () => void) {
  const query = window.matchMedia(desktopPointerQuery)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

function hasDesktopPointer() {
  return window.matchMedia(desktopPointerQuery).matches
}

function serverPointer() {
  return false
}

type DraggedCommitment = { id: string; category: string }
type PendingMove = { id: string; targetCategory: string }
type DragContext = {
  enabled: boolean
  isPending: boolean
  dragged: DraggedCommitment | null
  pendingMove: PendingMove | null
  movingLabel: (category: string) => string
  targetCategory: string | null
  instructionId: string
  startDrag: (item: DraggedCommitment, event: DragEvent<HTMLTableRowElement>) => void
  endDrag: () => void
  overCategory: (category: string, event: DragEvent<HTMLTableRowElement>) => void
  leaveCategory: (category: string, event: DragEvent<HTMLTableRowElement>) => void
  dropCategory: (category: string, event: DragEvent<HTMLTableRowElement>) => void
}

const CommitmentDragContext = createContext<DragContext | null>(null)

export function CommitmentCategoryDragProvider({
  children,
  canEdit,
  labels,
  moveAction,
}: {
  children: ReactNode
  canEdit: boolean
  labels: Pick<(typeof dictionaries)[Locale]["actions"], "moveCommitmentHint" | "movingCommitment" | "movingCommitmentTo" | "commitmentMoved" | "moveCommitmentError">
  moveAction: (id: string, targetCategory: string) => Promise<void>
}) {
  const desktopPointer = useSyncExternalStore(subscribePointer, hasDesktopPointer, serverPointer)
  const enabled = canEdit && desktopPointer
  const instructionId = useId()
  const [dragged, setDragged] = useState<DraggedCommitment | null>(null)
  const draggedRef = useRef<DraggedCommitment | null>(null)
  const [targetCategory, setTargetCategory] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const [lastMove, setLastMove] = useState<PendingMove | null>(null)
  const pendingMove = isPending ? lastMove : null
  const savingRef = useRef(false)

  function endDrag() {
    draggedRef.current = null
    setDragged(null)
    setTargetCategory(null)
  }

  function canDrop(category: string, event: DragEvent<HTMLTableRowElement>) {
    return enabled && !isPending && !savingRef.current && draggedRef.current !== null &&
      draggedRef.current.category !== category && event.dataTransfer.types.includes(dragType)
  }

  const context: DragContext = {
    enabled,
    isPending,
    dragged,
    pendingMove,
    movingLabel: (category) => labels.movingCommitmentTo.replace("{category}", category),
    targetCategory,
    instructionId,
    startDrag(item, event) {
      if (!enabled || isPending || savingRef.current) {
        event.preventDefault()
        return
      }
      event.dataTransfer.effectAllowed = "move"
      event.dataTransfer.setData(dragType, item.id)
      draggedRef.current = item
      setDragged(item)
    },
    endDrag,
    overCategory(category, event) {
      if (!canDrop(category, event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = "move"
      setTargetCategory(category)
    },
    leaveCategory(category, event) {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
      setTargetCategory((current) => current === category ? null : current)
    },
    dropCategory(category, event) {
      const item = draggedRef.current
      if (!item || !canDrop(category, event)) return
      event.preventDefault()
      event.stopPropagation()
      savingRef.current = true
      endDrag()
      setLastMove({ id: item.id, targetCategory: category })
      const toastId = toast.loading(labels.movingCommitmentTo.replace("{category}", category))
      startTransition(async () => {
        try {
          await moveAction(item.id, category)
          toast.success(labels.commitmentMoved.replace("{category}", category), { id: toastId })
        } catch (error) {
          toast.error(error instanceof Error ? error.message : labels.moveCommitmentError, { id: toastId })
        } finally {
          savingRef.current = false
        }
      })
    },
  }

  return (
    <CommitmentDragContext value={context}>
      {enabled ? (
        <p className="mb-3 px-2 text-xs text-muted-foreground" id={instructionId} role="status">
          {isPending ? labels.movingCommitment : labels.moveCommitmentHint}
        </p>
      ) : null}
      <div aria-busy={isPending}>
        {children}
      </div>
    </CommitmentDragContext>
  )
}

export function DraggableCommitmentRow({
  category,
  commitmentId,
  className,
  onDragStart,
  onDragEnd,
  onPointerDownCapture,
  ...props
}: ComponentProps<typeof TableRow> & { category: string; commitmentId: string }) {
  const context = useContext(CommitmentDragContext)
  const blockedRef = useRef(false)
  const enabled = Boolean(context?.enabled && !context.isPending)
  const dragging = context?.dragged?.id === commitmentId
  const moving = context?.pendingMove?.id === commitmentId

  return (
    <TableRow
      {...props}
      aria-busy={moving || undefined}
      aria-describedby={enabled ? context?.instructionId : props["aria-describedby"]}
      className={cn(
        className,
        enabled && "cursor-grab active:cursor-grabbing",
        dragging && "opacity-40",
        moving && "cursor-progress opacity-60 transition-opacity"
      )}
      data-commitment-id={commitmentId}
      data-dragging={dragging || undefined}
      data-moving={moving || undefined}
      draggable={enabled}
      onPointerDownCapture={(event) => {
        onPointerDownCapture?.(event)
        blockedRef.current = event.pointerType === "touch" ||
          (event.target instanceof Element && Boolean(event.target.closest(interactiveSelector)))
      }}
      onDragStart={(event) => {
        onDragStart?.(event)
        if (event.defaultPrevented) return
        if (blockedRef.current || !enabled) {
          event.preventDefault()
          return
        }
        context?.startDrag({ id: commitmentId, category }, event)
      }}
      onDragEnd={(event) => {
        onDragEnd?.(event)
        context?.endDrag()
      }}
    />
  )
}

export function CommitmentMoveStatus({ commitmentId }: { commitmentId: string }) {
  const context = useContext(CommitmentDragContext)
  const target = context?.pendingMove?.id === commitmentId ? context.pendingMove.targetCategory : null
  if (!context || !target) return null

  return (
    <span
      aria-label={context.movingLabel(target)}
      className="inline-flex min-w-0 shrink items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary"
      role="status"
    >
      <Loader2Icon aria-hidden="true" className="size-3 shrink-0 animate-spin motion-reduce:animate-none" />
      <ArrowRightIcon aria-hidden="true" className="size-3 shrink-0" />
      <span aria-hidden="true" className="truncate">{target}</span>
    </span>
  )
}

export function useCommitmentCategoryDrop(category: string, acceptDrop: boolean) {
  const context = useContext(CommitmentDragContext)
  const enabled = acceptDrop && context?.enabled
  const receiving = Boolean(acceptDrop && context?.pendingMove?.targetCategory === category)

  return {
    "data-category-drop-target": enabled ? category : undefined,
    "data-drop-active": enabled && context?.targetCategory === category || undefined,
    "data-drop-pending": receiving || undefined,
    onDragOver: enabled ? (event: DragEvent<HTMLTableRowElement>) => context.overCategory(category, event) : undefined,
    onDragLeave: enabled ? (event: DragEvent<HTMLTableRowElement>) => context.leaveCategory(category, event) : undefined,
    onDrop: enabled ? (event: DragEvent<HTMLTableRowElement>) => context.dropCategory(category, event) : undefined,
  }
}
