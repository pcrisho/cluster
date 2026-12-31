import type {
  Hocuspocus,
  onRequestPayload,
  onStoreDocumentPayload,
} from "@hocuspocus/server"
import { createHash, timingSafeEqual } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { recheck, type RecheckScope } from "./access"
import { CollabApiError, type ApiClient } from "./api-client"
import { isWhiteboard } from "./codecs"
import {
  InvalidContentError,
  fieldsToYdoc,
  replaceBody,
  replaceFields,
  ydocToRepairedFields,
} from "./convert"
import { parseDocumentName } from "./document-name"
import { DELETED } from "./hooks/documents"
import type { Log } from "./log"
import type { CollabFields } from "./types"

/** A restored body is as big as a page; the API already limits the document to 10 MB. */
const MAX_BODY_BYTES = 16 * 1024 * 1024

export interface ControlDeps {
  secret: string
  api: Pick<ApiClient, "authorizeUser">
  log: Log
  /** Forget a deleted page's document so it is never saved again. */
  discard: (documentName: string) => void
  /** Whether the last save of the document failed (Hocuspocus swallows that error). */
  storeFailed: (documentName: string) => boolean
}

class BadRequest extends Error {}
/** The document is not what the caller read any more. */
class Changed extends Error {}

/**
 * Routes the API calls to POST /control/*: recheck access, close a deleted page, save now, and
 * replace the body (restore a version, an agent's edit). The secret is compared in constant time; the proxy never
 * publishes this path. `handle` returns true when the request was a control request.
 */
export function createControl(deps: ControlDeps) {
  const secretHash = sha256(deps.secret)
  const background = new Set<Promise<void>>()

  async function handle({
    request,
    response,
    instance,
  }: onRequestPayload): Promise<boolean> {
    const path = new URL(request.url ?? "/", "http://localhost").pathname
    if (!path.startsWith("/control/")) return false
    const send = (status: number, body: unknown = { ok: status < 400 }) => {
      response.writeHead(status, { "Content-Type": "application/json" })
      response.end(JSON.stringify(body))
    }
    if (request.method !== "POST") return send(405), true
    const given = request.headers["x-collab-secret"]
    if (typeof given !== "string" || !timingSafeEqual(sha256(given), secretHash))
      return send(401), true

    try {
      const body = await readJson(request)
      switch (path) {
        case "/control/recheck":
          startRecheck(instance, parseScope(body))
          return send(202), true
        case "/control/close":
          close(instance, documentNameOf(body))
          return send(200), true
        case "/control/flush":
          await flush(instance, documentNameOf(body))
          return send(200), true
        case "/control/replace":
          return (
            send(200, {
              ok: true,
              fields: await replace(
                instance,
                documentNameOf(body),
                parseReplacement(body)
              ),
            }),
            true
          )
        default:
          return send(404), true
      }
    } catch (error) {
      send(...statusOf(error, deps.log))
      return true
    }
  }

  /** Answers 202 at once; the API does not wait for one call per connection. */
  function startRecheck(instance: Hocuspocus, scope: RecheckScope) {
    const run = recheck(instance, deps.api, scope, deps.log)
      .catch(() => deps.log("recheck-failed", {}))
      .finally(() => background.delete(run))
    background.add(run)
  }

  function close(instance: Hocuspocus, documentName: string) {
    deps.discard(documentName)
    for (const connection of instance.documents
      .get(documentName)
      ?.getConnections() ?? [])
      connection.close(DELETED)
  }

  /** Saves the live document now. Nothing is open: the stored state is already the latest. */
  async function flush(instance: Hocuspocus, documentName: string) {
    const document = instance.documents.get(documentName)
    if (!document) return
    const payload: onStoreDocumentPayload = {
      clientsCount: document.getConnectionsCount(),
      document,
      lastContext: undefined,
      lastTransactionOrigin: undefined,
      documentName,
      instance,
    }
    await instance.storeDocumentHooks(document, payload, true)
    if (deps.storeFailed(documentName))
      throw new CollabApiError("unavailable", undefined, "the save failed")
  }

  /**
   * Writes the body (and the title, when given) and answers with the document as written. With
   * `expected`, only if the live document still is what its author read: compared in the same
   * transaction, so nothing can come in between.
   */
  async function replace(
    instance: Hocuspocus,
    documentName: string,
    { body, title, expected, userId }: Replacement
  ): Promise<CollabFields> {
    // Restoring a version replaces a rich-text body; whiteboards have no versions.
    if (isWhiteboard(parseDocumentName(documentName).kind))
      throw new BadRequest("whiteboards cannot be replaced")
    const direct = await instance.openDirectConnection(documentName, { userId })
    try {
      let written!: CollabFields
      await direct.transact((document) => {
        if (expected && !isSame(ydocToRepairedFields(document).fields, expected))
          throw new Changed()
        if (title === undefined) replaceBody(document, body)
        else replaceFields(document, { body, title })
        written = ydocToRepairedFields(document).fields
      })
      await flush(instance, documentName)
      return written
    } finally {
      await direct.disconnect()
    }
  }

  return {
    handle,
    /** Resolves when the rechecks started so far are done (tests). */
    settled: async () => void (await Promise.all([...background])),
  }
}

interface Body {
  scope?: unknown
  id?: unknown
  documentName?: unknown
  body?: unknown
  title?: unknown
  expected?: unknown
  userId?: unknown
}

interface Replacement {
  body: Record<string, unknown>
  title?: string
  /** Without a title only the body is compared. */
  expected?: { body: Record<string, unknown>; title?: string }
  /** Who the change is credited to. */
  userId?: string
}

function parseReplacement(input: unknown): Replacement {
  const { body, title, expected, userId } = input as Body
  if (!isObject(body)) throw new BadRequest("body is required")
  if (!isOptionalString(title) || !isOptionalString(userId))
    throw new BadRequest("title and userId must be text")
  if (expected === undefined) return { body, title, userId }
  if (
    !isObject(expected) ||
    !isObject(expected.body) ||
    !isOptionalString(expected.title)
  )
    throw new BadRequest("expected must hold a body and, optionally, a title")
  return {
    body,
    title,
    userId,
    expected: { body: expected.body, title: expected.title },
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null
const isOptionalString = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === "string"

/** Both through the schema, so a default written or left out makes no difference. */
function isSame(
  live: CollabFields,
  { body, title = live.title }: NonNullable<Replacement["expected"]>
): boolean {
  return isDeepStrictEqual(
    live,
    ydocToRepairedFields(fieldsToYdoc({ body, title })).fields
  )
}

function parseScope(body: unknown): RecheckScope {
  const { scope, id } = body as Body
  if (scope === "all") return { scope }
  if ((scope === "page" || scope === "user") && typeof id === "string" && id)
    return { scope, id }
  throw new BadRequest("scope must be all, page or user (with an id)")
}

function documentNameOf(body: unknown): string {
  const { documentName } = body as Body
  try {
    if (typeof documentName !== "string") throw new Error()
    parseDocumentName(documentName)
    return documentName
  } catch {
    throw new BadRequest("documentName is not valid")
  }
}

async function readJson(request: onRequestPayload["request"]): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new BadRequest("body too large")
    chunks.push(chunk as Buffer)
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"))
    if (typeof parsed !== "object" || parsed === null) throw new Error()
    return parsed
  } catch {
    throw new BadRequest("body must be a JSON object")
  }
}

function statusOf(error: unknown, log: Log): [number, unknown] {
  if (error instanceof BadRequest) return [400, { message: error.message }]
  if (error instanceof Changed)
    return [409, { message: "the document changed" }]
  if (error instanceof InvalidContentError) return [422, { message: error.message }]
  if (error instanceof CollabApiError && error.kind === "not_found")
    return [404, { message: "document not found" }]
  log("control-failed", {
    reason: error instanceof Error ? error.name : "unknown",
  })
  return [503, { message: "the service could not complete the request" }]
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest()
}
