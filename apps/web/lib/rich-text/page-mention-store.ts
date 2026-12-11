"use client"

import { useEffect, useSyncExternalStore } from "react"

import { pageMentionsApi } from "@/lib/documents/api"
import type { ResolvedPageMention } from "@/lib/documents/types"

const TTL_MS = 60_000
const BATCH_DELAY_MS = 40

interface Entry {
  value: ResolvedPageMention | null
  at: number
}

const cache = new Map<string, Entry>()
const listeners = new Map<string, Set<() => void>>()
const pending = new Set<string>()
let flushTimer: ReturnType<typeof setTimeout> | null = null

function notify(id: string) {
  const subs = listeners.get(id)
  if (!subs) return
  for (const fn of subs) fn()
}

function scheduleFlush() {
  if (flushTimer !== null) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    const batch = [...pending].slice(0, 50)
    for (const id of batch) pending.delete(id)
    if (pending.size > 0) scheduleFlush()
    if (batch.length === 0) return

    void pageMentionsApi
      .resolve(batch)
      .then((res) => {
        const now = Date.now()
        const found = new Map(res.data.map((p) => [p.id, p]))
        for (const id of batch) {
          cache.set(id, { value: found.get(id) ?? null, at: now })
          notify(id)
        }
      })
      .catch(() => {
        // Leave cache empty so the chip keeps its fallback label and may retry later.
      })
  }, BATCH_DELAY_MS)
}

/**
 * Feeds the store with already-loaded space pages (e.g. from `SpaceProvider`) so same-space
 * `pageMention` chips reflect live titles and icons with zero extra network calls.
 */
export function seedPageMentions(
  spaceId: string,
  spaceName: string,
  pages: Array<{
    id: string
    title: string
    status: "DRAFT" | "PUBLISHED" | "ARCHIVED"
    iconType: "LUCIDE" | "EMOJI"
    icon: string | null
    emoji: string | null
  }>
) {
  const now = Date.now()
  for (const p of pages) {
    const next: ResolvedPageMention = {
      id: p.id,
      title: p.title,
      status: p.status,
      iconType: p.iconType,
      icon: p.icon,
      emoji: p.emoji,
      spaceId,
      spaceName,
      archived: p.status === "ARCHIVED",
    }
    const prev = cache.get(p.id)?.value
    cache.set(p.id, { value: next, at: now })
    if (
      !prev ||
      prev.title !== next.title ||
      prev.status !== next.status ||
      prev.iconType !== next.iconType ||
      prev.icon !== next.icon ||
      prev.emoji !== next.emoji
    ) {
      notify(p.id)
    }
  }
}

function subscribe(id: string, cb: () => void) {
  let subs = listeners.get(id)
  if (!subs) {
    subs = new Set()
    listeners.set(id, subs)
  }
  subs.add(cb)
  return () => {
    subs?.delete(cb)
    if (subs?.size === 0) listeners.delete(id)
  }
}

function getSnapshot(
  id: string | null
): ResolvedPageMention | null | undefined {
  if (!id) return undefined
  const entry = cache.get(id)
  if (!entry) return undefined
  return entry.value
}

/**
 * Returns live metadata for a `pageMention` ID:
 *   - `ResolvedPageMention`: resolved (live title, icon, space, status)
 *   - `null`: resolved as missing/inaccessible
 *   - `undefined`: not resolved yet (use stored fallback attributes)
 */
export function useResolvedPageMention(
  id: string | null
): ResolvedPageMention | null | undefined {
  const value = useSyncExternalStore(
    (cb) => (id ? subscribe(id, cb) : () => {}),
    () => getSnapshot(id),
    () => undefined
  )

  useEffect(() => {
    if (!id) return
    const entry = cache.get(id)
    if (entry && Date.now() - entry.at < TTL_MS) return
    pending.add(id)
    scheduleFlush()
  }, [id])

  return value
}
