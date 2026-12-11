"use client"

import { useCallback, useEffect, useRef } from "react"

/**
 * Flashes the element's background with the primary tint for a second when `on` turns true (a row
 * that just received a drop). Skipped under `prefers-reduced-motion`. Pass the returned setter to
 * the element's `ref`.
 */
export function useFlash<T extends HTMLElement>(on: boolean) {
  const node = useRef<T | null>(null)
  const set = useCallback((el: T | null) => {
    node.current = el
  }, [])
  useEffect(() => {
    const el = node.current
    if (!on || !el || typeof el.animate !== "function") return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    el.animate(
      [
        {
          backgroundColor:
            "color-mix(in oklab, var(--primary) 22%, transparent)",
        },
        { backgroundColor: "transparent" },
      ],
      { duration: 1000, easing: "ease-out" }
    )
  }, [on])
  return set
}
