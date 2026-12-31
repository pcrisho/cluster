"use client"

import { useState } from "react"
import { useTranslations } from "next-intl"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { agentsApi, type AgentGrant, type AgentOptions } from "@/lib/agents-api"
import { getErrorMessage } from "@/lib/api"
import { AgentGrantFields, isGrantComplete } from "./agent-grant-fields"
import { CopyField } from "./copy-field"

/** The API accepts up to 365. */
const LIFETIMES = [7, 30, 90, 180, 365]

/** Creates a personal token for a tool that cannot sign in. The token is shown once, here. */
export function CreateTokenDialog({
  options,
  onCreated,
  onClose,
}: {
  options: AgentOptions
  onCreated: () => void
  onClose: () => void
}) {
  const t = useTranslations("settings.agents.token")
  const tc = useTranslations("common")
  const [name, setName] = useState("")
  const [days, setDays] = useState(90)
  const [grant, setGrant] = useState<AgentGrant>({
    canWrite: false,
    spaceIds: null,
  })
  const [token, setToken] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function create() {
    setSaving(true)
    setError(null)
    try {
      const created = await agentsApi.createToken({
        ...grant,
        name: name.trim(),
        expiresInDays: days,
      })
      setToken(created.token)
      onCreated()
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent
        // The token cannot be shown again: only the button or Escape closes it.
        onInteractOutside={(e) => token && e.preventDefault()}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>{token ? t("readyTitle") : t("title")}</DialogTitle>
          <DialogDescription>
            {token ? t("readyBody") : t("body")}
          </DialogDescription>
        </DialogHeader>
        {token ? (
          <>
            <CopyField id="agent-token" label={t("value")} value={token} />
            <DialogFooter>
              <Button onClick={onClose}>{t("done")}</Button>
            </DialogFooter>
          </>
        ) : (
          <form
            className="contents"
            onSubmit={(e) => {
              e.preventDefault()
              void create()
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="agent-token-name">{t("name")}</FieldLabel>
                <Input
                  id="agent-token-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={60}
                  placeholder={t("namePlaceholder")}
                  disabled={saving}
                  autoFocus
                />
              </Field>
              <AgentGrantFields
                value={grant}
                options={options}
                disabled={saving}
                onChange={setGrant}
              />
              <Field>
                <FieldLabel htmlFor="agent-token-days">
                  {t("expires")}
                </FieldLabel>
                <Select
                  value={String(days)}
                  onValueChange={(v) => setDays(Number(v))}
                  disabled={saving}
                >
                  <SelectTrigger id="agent-token-days" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LIFETIMES.map((count) => (
                      <SelectItem key={count} value={String(count)}>
                        {t("days", { count })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {error && <FieldError>{error}</FieldError>}
            </FieldGroup>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={onClose}
                disabled={saving}
              >
                {tc("cancel")}
              </Button>
              <Button
                type="submit"
                disabled={saving || !name.trim() || !isGrantComplete(grant)}
              >
                {saving && <Spinner data-icon="inline-start" />}
                {t("create")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
