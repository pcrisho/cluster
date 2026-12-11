"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import {
  Building2Icon,
  CircleHelpIcon,
  FileTextIcon,
  LinkIcon,
  ListChecksIcon,
  MailCheckIcon,
  PaperclipIcon,
  PauseCircleIcon,
  PlayCircleIcon,
  SearchXIcon,
  type LucideIcon,
} from "lucide-react"
import { useLocale, useTranslations } from "next-intl"

import { getErrorCode, getErrorMessage } from "@/lib/api"
import {
  getPublicCourse,
  signupForPublicCourse,
  type PublicCourse,
} from "@/lib/grow-api"
import { durationText } from "@/lib/learner-status"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { EntityGlyph } from "@/components/shared/entity-glyph"
import { ClusterWordmark } from "@/components/shared/cluster-wordmark"
import { Turnstile, TURNSTILE_SITE_KEY } from "./turnstile"

type State =
  | { kind: "loading" }
  | { kind: "ready"; course: PublicCourse }
  | { kind: "notFound" }
  | { kind: "error" }

const KIND_ICON: Record<
  PublicCourse["sections"][number]["steps"][number]["kind"],
  LucideIcon
> = {
  text: FileTextIcon,
  video: PlayCircleIcon,
  link: LinkIcon,
  files: PaperclipIcon,
  quiz: ListChecksIcon,
}

/** Public: a public course's outline and the sign-up card (docs/specs/grow/public-courses E6, E7). No sign-in. */
export function PublicCoursePage({
  id,
  nonce,
}: {
  id: string
  nonce?: string
}) {
  const t = useTranslations("publicCourse")
  const [state, setState] = useState<State>({ kind: "loading" })

  useEffect(() => {
    getPublicCourse(id)
      .then((course) =>
        setState(course ? { kind: "ready", course } : { kind: "notFound" })
      )
      .catch(() => setState({ kind: "error" }))
  }, [id])

  const course = state.kind === "ready" ? state.course : null

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="flex items-center gap-3 border-b px-6 py-4">
        {course ? (
          <>
            <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
              {course.organization.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- the API's public logo, not a static asset
                <img
                  src={course.organization.logoUrl}
                  alt=""
                  className="size-full bg-card object-contain"
                />
              ) : (
                <Building2Icon className="size-5" aria-hidden />
              )}
            </span>
            <span className="truncate text-base font-semibold">
              {course.organization.name}
            </span>
          </>
        ) : (
          <ClusterWordmark
            label={t("logo")}
            className="h-8 w-auto text-foreground"
          />
        )}
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6">
        {state.kind === "loading" ? (
          <PublicCourseSkeleton />
        ) : state.kind === "ready" ? (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
            <CourseBody course={state.course} />
            <div className="lg:sticky lg:top-6">
              <SignupCard course={state.course} nonce={nonce} />
            </div>
          </div>
        ) : (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                {state.kind === "notFound" ? (
                  <SearchXIcon />
                ) : (
                  <CircleHelpIcon />
                )}
              </EmptyMedia>
              <EmptyTitle>
                {state.kind === "notFound" ? t("notFound") : t("loadFailed")}
              </EmptyTitle>
              <EmptyDescription>
                {state.kind === "notFound"
                  ? t("notFoundBody")
                  : t("loadFailedBody")}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </main>
    </div>
  )
}

function CourseBody({ course }: { course: PublicCourse }) {
  const t = useTranslations("publicCourse")
  const to = useTranslations("grow.courseOverview")
  const steps = course.sections.flatMap((s) => s.steps)
  const duration = durationText(course.estimatedMinutes)
  const stepCount = to("stepCount", { count: steps.length })

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <section className="flex min-w-0 gap-4">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
          <EntityGlyph
            iconType={course.iconType}
            icon={course.icon}
            emoji={course.emoji}
            fallback="graduation"
            size="lg"
          />
        </span>
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            {course.title}
          </h1>
          {course.description && (
            <p className="max-w-prose text-sm whitespace-pre-line text-muted-foreground">
              {course.description}
            </p>
          )}
          {steps.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {duration
                ? to("stepsAndDuration", { steps: stepCount, duration })
                : stepCount}
            </p>
          )}
        </div>
      </section>

      <section
        aria-labelledby="outline-heading"
        className="flex flex-col gap-3"
      >
        <div className="border-b pb-2">
          <h2 id="outline-heading" className="text-base font-semibold">
            {to("contentTitle")}
          </h2>
        </div>
        {steps.length === 0 ? (
          <p className="text-sm text-muted-foreground">{to("noSteps")}</p>
        ) : (
          <ol className="flex flex-col gap-4">
            {course.sections.map((section, index) => (
              <li key={index} className="flex flex-col gap-1">
                <h3 className="px-2 text-sm font-medium">
                  {index + 1}. {section.title}
                </h3>
                <ul className="flex flex-col gap-0.5 pl-4">
                  {section.steps.map((step, stepIndex) => {
                    const Icon = KIND_ICON[step.kind] ?? FileTextIcon
                    const meta = step.quiz
                      ? to("quizStepMeta", {
                          count: step.quiz.questionCount,
                          score: step.quiz.passPercent,
                        })
                      : [
                          t(`kinds.${step.kind}`),
                          durationText(step.minutes ?? 0)?.replace("~", ""),
                        ]
                          .filter(Boolean)
                          .join(" · ")
                    return (
                      <li
                        key={stepIndex}
                        className="flex items-center gap-3 rounded-md px-2 py-2 text-sm"
                      >
                        <Icon
                          className="size-4 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {step.title}
                        </span>
                        {step.optional && (
                          <Badge variant="muted">{to("optional")}</Badge>
                        )}
                        <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
                          {meta}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}

function SignupCard({
  course,
  nonce,
}: {
  course: PublicCourse
  nonce?: string
}) {
  const t = useTranslations("publicCourse")
  const locale = useLocale()
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [email, setEmail] = useState("")
  const [captcha, setCaptcha] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<{
    message: string
    code: string | null
  } | null>(null)
  const [sent, setSent] = useState(false)
  const onToken = useCallback((token: string | null) => setCaptcha(token), [])

  const signIn = `/login?next=${encodeURIComponent(`/c/${course.id}`)}&join=${course.id}`
  const needsCaptcha = !!TURNSTILE_SITE_KEY

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSending(true)
    try {
      await signupForPublicCourse(course.id, {
        firstName,
        lastName,
        email,
        locale,
        ...(captcha && { captchaToken: captcha }),
      })
      setSent(true)
    } catch (err) {
      setError({ message: getErrorMessage(err), code: getErrorCode(err) })
      // A Turnstile token is single-use: a new one for the next try.
      if (needsCaptcha) setResetKey((k) => k + 1)
    } finally {
      setSending(false)
    }
  }

  const emailInvalid = error?.code === "VALIDATION_FAILED"

  return (
    <section
      aria-labelledby="signup-heading"
      aria-live="polite"
      className="flex flex-col gap-4 rounded-xl border bg-card p-6"
    >
      {sent ? (
        <div className="flex flex-col items-center gap-2 text-center">
          <MailCheckIcon className="size-10 text-primary" aria-hidden />
          <h2 id="signup-heading" className="text-base font-semibold">
            {t("sentTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("sentBody", { email })}
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <h2 id="signup-heading" className="text-base font-semibold">
              {t("signupTitle")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t("signupDescription", {
                organization: course.organization.name,
              })}
            </p>
          </div>
          {course.signupOpen ? (
            <form onSubmit={submit}>
              <FieldGroup>
                <div className="grid grid-cols-2 gap-3">
                  <Field>
                    <FieldLabel htmlFor="signup-first">
                      {t("firstName")}
                    </FieldLabel>
                    <Input
                      id="signup-first"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      required
                      maxLength={100}
                      autoComplete="given-name"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="signup-last">
                      {t("lastName")}
                    </FieldLabel>
                    <Input
                      id="signup-last"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      required
                      maxLength={100}
                      autoComplete="family-name"
                    />
                  </Field>
                </div>
                <Field data-invalid={emailInvalid || undefined}>
                  <FieldLabel htmlFor="signup-email">{t("email")}</FieldLabel>
                  <Input
                    id="signup-email"
                    type="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      setError(null)
                    }}
                    required
                    maxLength={254}
                    autoComplete="email"
                    aria-invalid={emailInvalid || undefined}
                  />
                  {emailInvalid && <FieldError>{t("emailInvalid")}</FieldError>}
                </Field>
                {TURNSTILE_SITE_KEY && (
                  <Turnstile
                    siteKey={TURNSTILE_SITE_KEY}
                    nonce={nonce}
                    locale={locale}
                    resetKey={resetKey}
                    onToken={onToken}
                  />
                )}
                {error && !emailInvalid && (
                  <Alert variant="destructive">
                    <AlertDescription>{error.message}</AlertDescription>
                  </Alert>
                )}
                <Button
                  type="submit"
                  disabled={sending || (needsCaptcha && !captcha)}
                  aria-busy={sending || undefined}
                >
                  {sending && <Spinner data-icon="inline-start" />}
                  {sending ? t("submitting") : t("submit")}
                </Button>
              </FieldGroup>
            </form>
          ) : (
            <Alert variant="info">
              <PauseCircleIcon />
              <AlertTitle>{t("closedTitle")}</AlertTitle>
              <AlertDescription>{t("closedBody")}</AlertDescription>
            </Alert>
          )}
        </>
      )}
      <p className="text-center text-sm text-muted-foreground">
        {t("haveAccount")}{" "}
        <Link
          href={signIn}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {t("signIn")}
        </Link>
      </p>
    </section>
  )
}

function PublicCourseSkeleton() {
  return (
    <div
      className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]"
      aria-busy="true"
    >
      <div className="flex flex-col gap-4">
        <div className="flex gap-4">
          <Skeleton className="size-14 rounded-xl" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        </div>
        <Skeleton className="h-6 w-40" />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  )
}
