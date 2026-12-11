const BASE = "https://cluster.invalid"

/**
 * A `next` query value as a path of this app, or null when it is not one: only same-origin
 * relative paths survive (no `//host`, `/\host`, tab or newline tricks, no other scheme).
 */
export function safeNext(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/")) return null
  try {
    const url = new URL(value, BASE)
    if (url.origin !== BASE) return null
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return null
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** An id from the address bar, only when it is a UUID (it goes into a path). */
export function uuidParam(value: string | null | undefined): string | null {
  return value && UUID.test(value) ? value : null
}
