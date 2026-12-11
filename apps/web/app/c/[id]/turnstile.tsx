"use client"

import { useEffect, useRef, useState } from "react"
import Script from "next/script"

type TurnstileApi = {
  render: (
    el: HTMLElement,
    options: {
      sitekey: string
      language?: string
      callback: (token: string) => void
      "expired-callback": () => void
      "error-callback": () => void
    }
  ) => string
  reset: (widgetId: string) => void
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

/** The Turnstile site key, inlined at build time; unset = no captcha (the API then asks for none). */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY

/**
 * Cloudflare Turnstile, rendered explicitly. `onToken(null)` when the token expires or fails; a token is
 * single-use, so the parent bumps `resetKey` after every submit that used one.
 */
export function Turnstile({
  siteKey,
  nonce,
  locale,
  resetKey,
  onToken,
}: {
  siteKey: string
  nonce?: string
  locale: string
  resetKey: number
  onToken: (token: string | null) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const widget = useRef<string | null>(null)
  const callback = useRef(onToken)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    callback.current = onToken
  }, [onToken])

  useEffect(() => {
    const turnstile = window.turnstile
    if (!ready || !box.current || !turnstile) return
    widget.current = turnstile.render(box.current, {
      sitekey: siteKey,
      language: locale,
      callback: (token) => callback.current(token),
      "expired-callback": () => callback.current(null),
      "error-callback": () => callback.current(null),
    })
    return () => {
      if (widget.current) turnstile.remove(widget.current)
      widget.current = null
    }
  }, [ready, siteKey, locale])

  useEffect(() => {
    if (resetKey > 0 && widget.current) {
      window.turnstile?.reset(widget.current)
      callback.current(null)
    }
  }, [resetKey])

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        nonce={nonce}
        onReady={() => setReady(true)}
      />
      <div ref={box} className="min-h-16" />
    </>
  )
}
