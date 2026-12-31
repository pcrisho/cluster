import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common"
import { CollabConfig } from "./collab.config"
import type { CollabFields } from "./collab.types"

export type RecheckScope = { scope: "all" } | { scope: "page" | "user"; id: string }

const NOTIFY_TIMEOUT_MS = 3_000
/** `flush` and `replace` wait for collab to save. */
const SAVE_TIMEOUT_MS = 30_000

export const contentChanged = () =>
  new ConflictException({
    code: "CONTENT_CHANGED",
    message:
      "Someone changed this since you read it, so nothing was saved. Read it again and redo the edit on the new text",
  })

/**
 * The API's calls to the collab service (POST /control/*). Callers wrap `recheck` and `close` in
 * `bestEffort`: a collab outage must never fail the user's action. `flush` and `replace` are the
 * exception: a version or a restore only succeeds once the live document is saved.
 */
@Injectable()
export class CollabClient {
  constructor(private readonly config: CollabConfig) {}

  /** Asks collab to re-authorize the open connections in the scope (it answers before finishing). */
  recheck(scope: RecheckScope): Promise<void> {
    return this.post("recheck", scope, NOTIFY_TIMEOUT_MS)
  }

  /** The document was deleted: collab closes its connections and drops it without saving. */
  close(documentName: string): Promise<void> {
    return this.post("close", { documentName }, NOTIFY_TIMEOUT_MS)
  }

  /** Saves the live document now and waits for it. Fails with 503 when collab cannot do it. */
  async flush(documentName: string): Promise<void> {
    await this.mustSucceed("flush", { documentName }, SAVE_TIMEOUT_MS)
  }

  /**
   * Replaces the live body and waits for the save. Fails with 503 when collab cannot do it. With
   * `edit`, also the title, credited to a person, and only while the document is what they read:
   * otherwise 409. Answers with the document as written.
   */
  async replace(
    documentName: string,
    body: unknown,
    edit?: { userId: string; title?: string; expected: { body: unknown; title?: string } },
  ): Promise<CollabFields> {
    const { fields } = await this.mustSucceed<{ fields: CollabFields }>(
      "replace",
      { documentName, body, ...edit },
      SAVE_TIMEOUT_MS,
    )
    return fields
  }

  private async mustSucceed<T>(action: string, payload: unknown, timeoutMs: number): Promise<T> {
    try {
      return (await (await this.send(action, payload, timeoutMs)).json()) as T
    } catch (error) {
      if (error instanceof ConflictException) throw error
      throw new ServiceUnavailableException({
        code: "COLLAB_UNAVAILABLE",
        message: "Live editing is unavailable, try again in a moment",
      })
    }
  }

  private async post(action: string, payload: unknown, timeoutMs: number): Promise<void> {
    await this.send(action, payload, timeoutMs)
  }

  private async send(action: string, payload: unknown, timeoutMs: number): Promise<Response> {
    const secret = this.config.secret
    if (!secret) throw new Error("COLLAB_INTERNAL_SECRET is not set")
    const response = await fetch(`${this.config.url}/control/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Collab-Secret": secret },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (response.status === 409) throw contentChanged()
    if (!response.ok) throw new Error(`collab /control/${action} answered ${response.status}`)
    return response
  }
}
