"use client"

import { useTranslations } from "next-intl"

import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import type { AgentGrant, AgentOptions } from "@/lib/agents-api"

/** Whether a grant can be sent: limiting it to no space at all is refused by the API. */
export const isGrantComplete = (grant: AgentGrant) =>
  grant.spaceIds === null || grant.spaceIds.length > 0

/** What an agent may do and in which spaces: the same choice for a token and for the consent page. */
export function AgentGrantFields({
  value,
  options,
  disabled,
  onChange,
}: {
  value: AgentGrant
  options: AgentOptions
  disabled?: boolean
  onChange: (grant: AgentGrant) => void
}) {
  const t = useTranslations("settings.agents.grant")
  const { spaceIds } = value

  return (
    <>
      <FieldSet>
        <FieldLegend variant="label">{t("access")}</FieldLegend>
        <RadioGroup
          value={value.canWrite ? "write" : "read"}
          onValueChange={(v) => onChange({ ...value, canWrite: v === "write" })}
          disabled={disabled}
          className="gap-3"
        >
          <Choice id="agent-read" value="read" hint={t("readHint")}>
            {t("read")}
          </Choice>
          <Choice
            id="agent-write"
            value="write"
            hint={options.canWrite ? t("writeHint") : t("writeDenied")}
            disabled={!options.canWrite}
          >
            {t("write")}
          </Choice>
        </RadioGroup>
      </FieldSet>

      <FieldSet>
        <FieldLegend variant="label">{t("spaces")}</FieldLegend>
        <RadioGroup
          value={spaceIds ? "some" : "all"}
          onValueChange={(v) =>
            onChange({ ...value, spaceIds: v === "some" ? [] : null })
          }
          disabled={disabled}
          className="gap-3"
        >
          <Choice id="agent-all" value="all" hint={t("allHint")}>
            {t("all")}
          </Choice>
          <Choice id="agent-some" value="some">
            {t("some")}
          </Choice>
        </RadioGroup>
        {spaceIds &&
          (options.spaces.length === 0 ? (
            <FieldDescription>{t("none")}</FieldDescription>
          ) : (
            <div
              role="group"
              aria-label={t("pick")}
              className="flex max-h-48 flex-col gap-3 overflow-y-auto rounded-lg border p-3"
            >
              {options.spaces.map((space) => (
                <Field key={space.id} orientation="horizontal">
                  <Checkbox
                    id={`agent-space-${space.id}`}
                    checked={spaceIds.includes(space.id)}
                    disabled={disabled}
                    onCheckedChange={(on) =>
                      onChange({
                        ...value,
                        spaceIds: on
                          ? [...spaceIds, space.id]
                          : spaceIds.filter((id) => id !== space.id),
                      })
                    }
                  />
                  <FieldLabel
                    htmlFor={`agent-space-${space.id}`}
                    className="font-normal"
                  >
                    {space.name}
                  </FieldLabel>
                </Field>
              ))}
            </div>
          ))}
        {spaceIds?.length === 0 && options.spaces.length > 0 && (
          <FieldDescription>{t("pick")}</FieldDescription>
        )}
      </FieldSet>
    </>
  )
}

function Choice({
  id,
  value,
  hint,
  disabled,
  children,
}: {
  id: string
  value: string
  hint?: string
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <Field orientation="horizontal" data-disabled={disabled}>
      <RadioGroupItem
        id={id}
        value={value}
        disabled={disabled}
        aria-describedby={hint && `${id}-hint`}
      />
      <FieldContent>
        <FieldLabel htmlFor={id}>{children}</FieldLabel>
        {hint && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
      </FieldContent>
    </Field>
  )
}
