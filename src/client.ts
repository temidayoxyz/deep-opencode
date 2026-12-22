/**
 * HTTP client for the OpenCode v2 API surface this adapter uses.
 *
 * The base URL, session endpoints and event stream were read from a live
 * v2.0.18 server's `GET /openapi.json` and observed on the wire. No path or
 * payload shape is version-gated: `capabilities()` reports what the server
 * exposes so drift is visible in diagnostics instead of failing silently.
 */
import { authorizationHeader, type OpenCodeServer } from './server.ts'
import type { OpenCodeEvent, OpenCodeModelEntry, OpenCodeModelList, OpenCodeServerInfo } from './wire.ts'

/** Routes the adapter uses, named for the `operationId` each answers to. */
export const ROUTES = {
  info: '/api/info',
  modelList: '/api/model',
  sessionCreate: '/api/session',
  // Path segments are encoded: ids originate with the server, and an
  // unencoded value must never be able to traverse into a different route.
  sessionDelete: (id: string): string => `/api/session/${encodeURIComponent(id)}`,
  sessionModel: (id: string): string => `/api/session/${encodeURIComponent(id)}/model`,
  sessionPermissionReply: (id: string, request: string): string =>
    `/api/session/${encodeURIComponent(id)}/permission/${encodeURIComponent(request)}/reply`,
  sessionFormReply: (id: string, form: string): string =>
    `/api/session/${encodeURIComponent(id)}/form/${encodeURIComponent(form)}/reply`,
  sessionFormCancel: (id: string, form: string): string =>
    `/api/session/${encodeURIComponent(id)}/form/${encodeURIComponent(form)}`,
  sessionPrompt: (id: string): string => `/api/session/${encodeURIComponent(id)}/prompt`,
  sessionSynthetic: (id: string): string => `/api/session/${encodeURIComponent(id)}/synthetic`,
  sessionInterrupt: (id: string): string => `/api/session/${encodeURIComponent(id)}/interrupt`,
  eventSubscribe: '/api/event',
} as const

/** A failure carrying the stable code the harness routes on. */
export class OpenCodeRequestError extends Error {
  readonly status: number | undefined
  readonly code: string

  constructor(message: string, code: string, status?: number) {
    super(message)
    this.name = 'OpenCodeRequestError'
    this.code = code
    this.status = status
  }
}

/** Maps a transport or protocol failure onto one of the harness failure codes. */
function classify(status: number | undefined): string {
  if (status === 401) return 'AUTH'
  if (status === 403) return 'AUTH'
  if (status === 429) return 'RATE_LIMIT'
  if (status === 404) return 'NO_ADAPTER'
  if (status !== undefined && status >= 500) return 'PROVIDER'
  return 'TRANSPORT'
}

/** Thin wrapper over the running server's HTTP API. */
export class OpenCodeClient {
  readonly #server: OpenCodeServer

  constructor(server: OpenCodeServer) {
    this.#server = server
  }

  async #request(path: string, init: RequestInit = {}): Promise<Response> {
    let baseUrl: string
    let password: string
    try {
      const address = await this.#server.start()
      baseUrl = address.baseUrl
      password = address.password
    } catch (error) {
      throw new OpenCodeRequestError(
        `OpenCode server unavailable: ${error instanceof Error ? error.message : String(error)}`,
        'TRANSPORT',
      )
    }
    try {
      return await fetch(baseUrl + path, {
        ...init,
        headers: {
          Authorization: authorizationHeader(password),
          'Content-Type': 'application/json',
          ...(init.headers as Record<string, string> | undefined),
        },
      })
    } catch (error) {
      // Caller aborts keep their identity; every other transport failure is
      // classified so turn handling does not see a bare TypeError.
      if (error instanceof Error && error.name === 'AbortError') throw error
      throw new OpenCodeRequestError(
        `OpenCode request to ${path} failed: ${error instanceof Error ? error.message : String(error)}`,
        'TRANSPORT',
      )
    }
  }

  /** One JSON GET/POST/DELETE, raising `OpenCodeRequestError` on a non-2xx. */
  async #json<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await this.#request(path, init)
    const text = await response.text()
    if (!response.ok) {
      // OpenCode v2 returns tagged error bodies, and `message` is the useful part.
      let detail = text.slice(0, 400)
      try {
        const parsed = JSON.parse(text) as { message?: string; _tag?: string }
        detail = parsed.message ?? parsed._tag ?? detail
      } catch {
        // A non-JSON body is reported as-is; the status still classifies it.
      }
      throw new OpenCodeRequestError(
        `OpenCode ${init.method ?? 'GET'} ${path} failed (${response.status}): ${detail}`,
        classify(response.status),
        response.status,
      )
    }
    if (text.length === 0) return undefined as T
    let parsed: { data?: T }
    try {
      parsed = JSON.parse(text) as { data?: T }
    } catch {
      throw new OpenCodeRequestError(
        `OpenCode ${init.method ?? 'GET'} ${path} returned invalid JSON (${response.status})`,
        'PROTOCOL',
        response.status,
      )
    }
    return (parsed.data ?? parsed) as T
  }

  /** `GET /api/info` — the server's own version, for diagnostics only. */
  async info(): Promise<OpenCodeServerInfo> {
    return await this.#json<OpenCodeServerInfo>(ROUTES.info)
  }

  /**
   * `GET /api/model` — the authoritative catalogue, including the free models.
   *
   * `#json` already unwraps the `data` envelope, so the result is the entry
   * array itself. Both a bare array and an enveloped body are accepted so a
   * server that changes its envelope does not read as an empty catalogue.
   */
  async listModels(): Promise<OpenCodeModelEntry[]> {
    const body = await this.#json<OpenCodeModelEntry[] | OpenCodeModelList>(ROUTES.modelList)
    if (Array.isArray(body)) return body
    return body?.data ?? []
  }

  /** `POST /api/session` — one delegated session per dsh request. */
  async createSession(signal?: AbortSignal, permissions?: readonly PermissionRule[], agent?: string): Promise<string> {
    const session = await this.#json<{ id?: string }>(ROUTES.sessionCreate, {
      method: 'POST', signal, body: JSON.stringify({
        ...(this.#server.cwd === undefined ? {} : { location: { directory: this.#server.cwd } }),
        ...(permissions === undefined ? {} : { permissions }),
        ...(agent === undefined ? {} : { agent }),
      }),
    })
    if (session?.id === undefined) {
      throw new OpenCodeRequestError('OpenCode created a session without an id', 'PROTOCOL')
    }
    return session.id
  }

  async deleteSession(id: string): Promise<void> {
    try {
      await this.#json(ROUTES.sessionDelete(id), { method: 'DELETE', signal: AbortSignal.timeout(5_000) })
    } catch {
      // A session the server already reclaimed is not an error for the caller.
    }
  }

  /**
   * `POST /api/session/{id}/model` — pins the session's model.
   *
   * The body is `{model: {id, providerID}}`; the server rejects a flat string
   * and a `modelID` key, so both field names are load-bearing.
   */
  async setModel(id: string, model: string, providerID: string, signal?: AbortSignal): Promise<void> {
    await this.#json(ROUTES.sessionModel(id), {
      method: 'POST',
      signal,
      body: JSON.stringify({ model: { id: model, providerID } }),
    })
  }

  /** `POST /api/session/{id}/prompt` — enqueues one turn; output arrives on the event stream. */
  async prompt(id: string, text: string, signal?: AbortSignal, prompt?: { id: string; synthetic?: boolean }): Promise<void> {
    await this.#json(prompt?.synthetic ? ROUTES.sessionSynthetic(id) : ROUTES.sessionPrompt(id), {
      method: 'POST',
      signal,
      body: JSON.stringify({ text, ...(prompt === undefined ? {} : { id: prompt.id }) }),
    })
  }

  /** `POST /api/session/{id}/interrupt` — the cancellation path for an in-flight turn. */
  async interrupt(id: string): Promise<void> {
    try {
      await this.#json(ROUTES.sessionInterrupt(id), { method: 'POST', signal: AbortSignal.timeout(5_000) })
    } catch {
      // An already-idle session has nothing to interrupt.
    }
  }

  async replyPermission(id: string, request: string, decision: 'once' | 'always' | 'reject', signal?: AbortSignal): Promise<void> {
    await this.#json(ROUTES.sessionPermissionReply(id, request), { method: 'POST', body: JSON.stringify({ decision }), signal })
  }

  async replyForm(id: string, form: string, answer: Record<string, unknown>, signal?: AbortSignal): Promise<void> {
    await this.#json(ROUTES.sessionFormReply(id, form), { method: 'POST', body: JSON.stringify({ answer }), signal })
  }

  /**
   * `DELETE /api/session/{id}/form/{form}` — settle a form nobody answered.
   *
   * The optional message is passed to the asker, so an agent waiting on a
   * question learns why it received no answer instead of hanging.
   */
  async cancelForm(id: string, form: string, message?: string, signal?: AbortSignal): Promise<void> {
    const query = message === undefined || message === '' ? '' : `?message=${encodeURIComponent(message)}`
    await this.#json(`${ROUTES.sessionFormCancel(id, form)}${query}`, { method: 'DELETE', signal })
  }

  /**
   * `GET /api/event` — the server-sent event stream every delegated turn reads.
   *
   * Yields parsed frames until `signal` aborts. A transport failure propagates
   * so the caller can end the turn with a terminal failure rather than hanging.
   */
  async *events(signal: AbortSignal): AsyncGenerator<OpenCodeEvent> {
    let baseUrl: string
    let password: string
    try {
      const address = await this.#server.start()
      baseUrl = address.baseUrl
      password = address.password
    } catch (error) {
      throw new OpenCodeRequestError(
        `OpenCode server unavailable: ${error instanceof Error ? error.message : String(error)}`,
        'TRANSPORT',
      )
    }

    let response: Response
    try {
      response = await fetch(baseUrl + ROUTES.eventSubscribe, {
        headers: { Authorization: authorizationHeader(password), Accept: 'text/event-stream' },
        signal,
      })
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error
      throw new OpenCodeRequestError(
        `OpenCode event stream failed: ${error instanceof Error ? error.message : String(error)}`,
        'TRANSPORT',
      )
    }
    if (!response.ok || response.body === null) {
      throw new OpenCodeRequestError(
        `OpenCode event stream failed (${response.status})`,
        classify(response.status),
        response.status,
      )
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) return
        buffer += decoder.decode(value, { stream: true })
        let boundary = /\r?\n\r?\n/.exec(buffer)
        while (boundary !== null) {
          const frame = buffer.slice(0, boundary.index)
          buffer = buffer.slice(boundary.index + boundary[0].length)
          const payload = frame.split(/\r?\n/).filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trimStart()).join('\n')
          if (payload.length > 0) {
            let parsed: OpenCodeEvent | undefined
            try { parsed = JSON.parse(payload) as OpenCodeEvent } catch { /* Ignore non-JSON notices. */ }
            if (parsed !== undefined) yield parsed
          }
          boundary = /\r?\n\r?\n/.exec(buffer)
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined)
    }
  }
}

export interface PermissionRule { action: string; resource: string; effect: 'allow' | 'ask' | 'deny' }
