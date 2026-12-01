"use client"

import { type FormEvent, useState, useSyncExternalStore, useTransition } from "react"
import { CopyIcon, KeyRoundIcon, Loader2Icon, Trash2Icon } from "lucide-react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import type { Locale, dictionaries } from "@/lib/i18n/dictionaries"
import { MCP_ENDPOINT_PATH, MCP_TOKEN_NAME_MAX_LENGTH, normalizeMcpTokenName } from "@/lib/mcp/tokens"
import type { McpTokenCreateResult } from "@/server/mcp-token-actions"

type Dictionary = (typeof dictionaries)[Locale]
type Messages = Dictionary["settings"]["mcp"]

export type McpAccessToken = {
  id: string
  name: string
  tokenPrefix: string
  createdAt: string
  lastUsedAt: string | null
}

type McpAccessFormProps = {
  createAction: (formData: FormData) => Promise<McpTokenCreateResult>
  revokeAction: (tokenId: string) => Promise<{ error?: string }>
  dictionary: Dictionary
  locale: Locale
  tokens: McpAccessToken[]
}

function subscribeToNothing() {
  return () => {}
}

function useEndpointUrl() {
  return useSyncExternalStore(
    subscribeToNothing,
    () => new URL(MCP_ENDPOINT_PATH, window.location.origin).href,
    () => MCP_ENDPOINT_PATH
  )
}

async function copyText(value: string, messages: Messages) {
  try {
    await navigator.clipboard.writeText(value)
    toast.success(messages.copied)
  } catch {
    toast.error(messages.copyError)
  }
}

function formatDate(value: string, locale: Locale) {
  return new Date(value).toLocaleDateString(locale === "es" ? "es-ES" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

export function McpAccessForm({ createAction, revokeAction, dictionary, locale, tokens }: McpAccessFormProps) {
  const messages = dictionary.settings.mcp
  const router = useRouter()
  const endpointUrl = useEndpointUrl()
  const [isPending, startTransition] = useTransition()
  const [nameError, setNameError] = useState<string>()
  const [newToken, setNewToken] = useState("")

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const formData = new FormData(form)
    const name = normalizeMcpTokenName(formData.get("name"))
    if (!name) {
      setNameError(messages.nameError)
      return
    }
    setNameError(undefined)
    formData.set("name", name)
    startTransition(async () => {
      try {
        const result = await createAction(formData)
        if (result.error !== undefined) {
          toast.error(result.error)
          return
        }
        setNewToken(result.token)
        form.reset()
        toast.success(messages.created)
        router.refresh()
      } catch {
        toast.error(messages.createError)
      }
    })
  }

  return (
    <div className="flex flex-col gap-5">
      <Field>
        <FieldLabel htmlFor="mcp-endpoint-url">{messages.endpointLabel}</FieldLabel>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            className="min-h-11 font-mono text-sm"
            id="mcp-endpoint-url"
            readOnly
            value={endpointUrl}
            onFocus={(event) => event.target.select()}
          />
          <Button className="min-h-11" type="button" variant="outline" onClick={() => copyText(endpointUrl, messages)}>
            <CopyIcon data-icon="inline-start" />
            {messages.copy}
          </Button>
        </div>
      </Field>

      <form aria-busy={isPending} className="flex flex-col gap-4" onSubmit={onSubmit}>
        <FieldGroup>
          <Field data-invalid={Boolean(nameError)}>
            <FieldLabel htmlFor="mcp-token-name">{messages.nameLabel}</FieldLabel>
            <Input
              className="min-h-11"
              id="mcp-token-name"
              aria-invalid={Boolean(nameError)}
              autoComplete="off"
              disabled={isPending}
              maxLength={MCP_TOKEN_NAME_MAX_LENGTH}
              name="name"
              placeholder={messages.namePlaceholder}
            />
            <FieldError>{nameError}</FieldError>
          </Field>
        </FieldGroup>
        <Button className="min-h-11 self-start" disabled={isPending} type="submit">
          {isPending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <KeyRoundIcon data-icon="inline-start" />}
          {isPending ? messages.creating : messages.create}
        </Button>
      </form>

      {newToken ? (
        <div className="flex flex-col gap-2 rounded-xl border border-primary/30 bg-muted/40 p-4" aria-live="polite">
          <FieldLabel htmlFor="mcp-new-token">{messages.newTokenTitle}</FieldLabel>
          <FieldDescription>{messages.newTokenDescription}</FieldDescription>
          <Input
            className="min-h-11 font-mono text-sm"
            id="mcp-new-token"
            readOnly
            value={newToken}
            onFocus={(event) => event.target.select()}
          />
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-11" type="button" variant="outline" onClick={() => copyText(newToken, messages)}>
              <CopyIcon data-icon="inline-start" />
              {messages.copy}
            </Button>
            <Button className="min-h-11" type="button" variant="ghost" onClick={() => setNewToken("")}>
              {messages.done}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-3">
        <h3 className="font-bold">{messages.tokensTitle}</h3>
        {!tokens.length ? <p className="text-sm text-muted-foreground">{messages.empty}</p> : null}
        {tokens.map((token) => (
          <div
            key={token.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="break-all text-sm font-semibold">{token.name}</p>
                <Badge variant="secondary">{messages.readOnly}</Badge>
              </div>
              <p className="break-all font-mono text-xs text-muted-foreground">{token.tokenPrefix}…</p>
              <p className="text-xs text-muted-foreground">
                {messages.createdOn.replace("{date}", formatDate(token.createdAt, locale))} ·{" "}
                {token.lastUsedAt
                  ? messages.lastUsed.replace("{date}", formatDate(token.lastUsedAt, locale))
                  : messages.neverUsed}
              </p>
            </div>
            <McpTokenRevokeDialog
              action={() => revokeAction(token.id)}
              cancelLabel={dictionary.actions.cancel}
              messages={messages}
              tokenName={token.name}
            />
          </div>
        ))}
      </div>
    </div>
  )
}

function McpTokenRevokeDialog({
  action,
  cancelLabel,
  messages,
  tokenName,
}: {
  action: () => Promise<{ error?: string }>
  cancelLabel: string
  messages: Messages
  tokenName: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            aria-label={messages.revokeLabel.replace("{name}", tokenName)}
            className="min-h-11"
            type="button"
            variant="ghost"
          />
        }
      >
        <Trash2Icon data-icon="inline-start" />
        {messages.revoke}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{messages.revokeTitle.replace("{name}", tokenName)}</DialogTitle>
          <DialogDescription>{messages.revokeDescription}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button disabled={isPending} onClick={() => setOpen(false)} type="button" variant="outline">
            {cancelLabel}
          </Button>
          <Button
            disabled={isPending}
            onClick={() => {
              startTransition(async () => {
                try {
                  const result = await action()
                  if (result.error) {
                    toast.error(result.error)
                    return
                  }
                  toast.success(messages.revoked)
                  setOpen(false)
                  router.refresh()
                } catch {
                  toast.error(messages.revokeError)
                }
              })
            }}
            type="button"
            variant="destructive"
          >
            {isPending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
            {messages.revoke}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
