/** Files uploaded at once: under the API's document gate (10) and its 60-per-minute limit. */
export const UPLOAD_CONCURRENCY = 3
/** Files accepted from one drop or one selection; the rest are left out with a notice. */
export const UPLOAD_BATCH_MAX = 20

export type UploadStatus = "queued" | "uploading" | "done" | "failed"

export interface UploadEntry {
  id: string
  name: string
  status: UploadStatus
  /** Why it failed, ready to show. */
  error?: string
  /** False when trying again cannot help (a type or size the catalog refuses). */
  retryable?: boolean
}

/** The server is busy for now (gate full, rate limit): worth waiting and trying again. */
export function isBusy(error: unknown): boolean {
  const e = error as { code?: string; status?: number } | null
  return e?.code === "UPLOAD_BUSY" || e?.status === 429
}

/**
 * Runs `upload` over every item, at most `concurrency` at once. A busy answer is retried after
 * `retryDelays[n]` ms; any other error fails only that item. Never throws.
 */
export async function runUploads<T>(
  items: T[],
  upload: (item: T) => Promise<void>,
  hooks: {
    onStart: (item: T) => void
    onDone: (item: T) => void
    onFail: (item: T, error: unknown) => void
  },
  options: {
    concurrency?: number
    retryDelays?: number[]
    wait?: (ms: number) => Promise<void>
  } = {}
): Promise<void> {
  const {
    concurrency = UPLOAD_CONCURRENCY,
    retryDelays = [2000, 5000, 10000],
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options
  const queue = [...items]

  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      hooks.onStart(item)
      for (let attempt = 0; ; attempt++) {
        try {
          await upload(item)
          hooks.onDone(item)
          break
        } catch (error) {
          if (isBusy(error) && attempt < retryDelays.length) {
            await wait(retryDelays[attempt])
            continue
          }
          hooks.onFail(item, error)
          break
        }
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, worker)
  )
}
