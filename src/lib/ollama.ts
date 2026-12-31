import { apiBase, authHeaders } from './desktop'
import { SYSTEM_PROMPT } from './persona'
import type { ChatStats } from './types'

export const HOST = apiBase()
export const DEFAULT_MODEL = 'qwen3-8b'
export const EMBED_MODEL = import.meta.env.VITE_EMBED_MODEL ?? 'nomic-embed'

const api = (path: string) => `${apiBase()}/api${path}`
const authJson = (extra: HeadersInit = {}) => authHeaders({ 'Content-Type': 'application/json', ...extra })

const REQUEST_TIMEOUT_MS = 15000
const RETRIES = 2

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })

const isAbort = (error: unknown) => (error as Error)?.name === 'AbortError'

const fetchWithTimeout = async (url: string, init: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS) => {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  const onAbort = () => controller.abort()
  if (init.signal) {
    if (init.signal.aborted) controller.abort()
    else init.signal.addEventListener('abort', onAbort, { once: true })
  }
  try {
    return await fetch(url, { ...init, headers: authHeaders(init.headers), signal: controller.signal })
  } finally {
    clearTimeout(timeout)
    init.signal?.removeEventListener('abort', onAbort)
  }
}

const withRetry = async <T>(fn: () => Promise<T>, retries = RETRIES, signal?: AbortSignal): Promise<T> => {
  let last: unknown
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fn()
    } catch (error) {
      last = error
      if (isAbort(error) || attempt === retries) break
      await sleep(350 * (attempt + 1), signal)
    }
  }
  throw last
}

export interface OllamaModel {
  name: string
  size: number
  modified: string
}

export interface PullProgress {
  status: string
  percent: number | null
}

export interface ChatOptions {
  temperature?: number
  num_ctx?: number
  keep_alive?: string | number
  num_predict?: number
}

export interface OutgoingMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
  images?: string[]
}

export interface OllamaTool {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export interface OllamaToolCall {
  function: {
    name: string
    arguments: Record<string, unknown> | string
  }
}

export interface ChatRequest {
  model: string
  messages: OutgoingMessage[]
  system?: string
  format?: 'json'
  options?: ChatOptions
  tools?: OllamaTool[]
  think?: boolean
  signal?: AbortSignal
  onContent?: (content: string) => void
  onThinking?: (thinking: string) => void
  onStatus?: (status: string) => void
}

export interface CompletionResult {
  content: string
  evalCount: number
  evalDuration: number
  totalDuration: number
  toolCalls: OllamaToolCall[]
}

export interface StreamResult {
  content: string
  thinking: string
  stats: ChatStats | null
}

const networkError = (error: unknown, fallback: string) =>
  isAbort(error) ? (error as Error) : new Error(fallback)

export async function listModels(signal?: AbortSignal): Promise<OllamaModel[]> {
  try {
    const response = await withRetry(() => fetchWithTimeout(api('/tags'), { signal }, 5000), 1, signal)
    if (!response.ok) return []
    const data = (await response.json()) as { models?: OllamaModel[] }
    return data.models ?? []
  } catch {
    return []
  }
}

export async function checkOllama(signal?: AbortSignal): Promise<boolean> {
  try {
    const response = await withRetry(() => fetchWithTimeout(api('/health'), { signal }, 4000), 1, signal)
    if (!response.ok) return false
    const data = (await response.json()) as { online?: boolean; provider?: string; engine?: { runtime_ready?: boolean; installed_chat?: string[] } }
    if (typeof data.online === 'boolean' && data.provider !== 'llamacpp') return data.online
    if (data.provider === 'llamacpp') return Boolean(data.online)
    return Boolean(data.online)
  } catch {
    return false
  }
}

export async function deleteModel(name: string): Promise<void> {
  let response: Response
  try {
    response = await fetchWithTimeout(api('/delete'), {
      method: 'DELETE',
      headers: authJson(),
      body: JSON.stringify({ name }),
    })
  } catch (error) {
    throw networkError(error, 'Il backend di L.U.N.A. non è raggiungibile.')
  }
  if (!response.ok) throw new Error(`Impossibile rimuovere ${name} (${response.status}).`)
}

export async function streamChat(request: ChatRequest): Promise<StreamResult> {
  let response: Response
  try {
    response = await withRetry(async () => {
      request.onStatus?.('Connessione al motore…')
      const res = await fetch(api('/chat'), {
        method: 'POST',
        headers: authJson(),
        signal: request.signal,
        body: JSON.stringify({
          model: request.model,
          stream: true,
          think: request.think ?? false,
          format: request.format,
          options: request.options,
          messages: [
            { role: 'system', content: request.system ?? SYSTEM_PROMPT },
            ...request.messages,
          ],
        }),
      })
      if (!res.ok && res.status >= 500) throw new Error(`HTTP ${res.status}`)
      return res
    }, 1, request.signal)
  } catch (error) {
    throw networkError(error, 'Il motore locale non è raggiungibile. Riprova.')
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new Error(`Modello ${request.model} non trovato. Scaricalo prima di usarlo.`)
    }
    let detail = ''
    try {
      const body = (await response.json()) as { error?: string }
      detail = body.error ? ` ${body.error}` : ''
    } catch {
      /* ignore */
    }
    throw new Error(`Errore motore (${response.status}).${detail}`)
  }

  const reader = response.body?.getReader()
  if (!reader) throw new Error('Streaming non disponibile.')

  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  let thinking = ''
  let stats: ChatStats | null = null

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (!line.trim()) continue
      let chunk: {
        message?: { content?: string; thinking?: string }
        error?: string
        done?: boolean
        done_reason?: string
        eval_count?: number
        eval_duration?: number
        prompt_eval_count?: number
        prompt_eval_duration?: number
        total_duration?: number
      }
      try {
        chunk = JSON.parse(line) as typeof chunk
      } catch {
        continue
      }

      if (chunk.error) throw new Error(chunk.error)

      if (chunk.done || chunk.eval_count !== undefined) {
        stats = {
          promptTokens: chunk.prompt_eval_count ?? 0,
          generatedTokens: chunk.eval_count ?? 0,
          evalDuration: chunk.eval_duration ?? 0,
          promptEvalDuration: chunk.prompt_eval_duration ?? 0,
          totalDuration: chunk.total_duration ?? 0,
          doneReason: chunk.done_reason,
        }
      }

      const reasoning = chunk.message?.thinking ?? ''
      if (reasoning) {
        thinking += reasoning
        request.onThinking?.(thinking)
      }

      const token = chunk.message?.content ?? ''
      if (token) {
        content += token
        request.onContent?.(content)
      }
    }
  }

  return { content, thinking, stats }
}

export async function completeOnce(request: ChatRequest): Promise<CompletionResult> {
  let response: Response
  try {
    response = await withRetry(
      () => {
        request.onStatus?.('Connessione al motore…')
        return fetchWithTimeout(
          api('/chat'),
          {
            method: 'POST',
            headers: authJson(),
            signal: request.signal,
            body: JSON.stringify({
              model: request.model,
              stream: false,
              think: request.think ?? false,
              format: request.format,
              tools: request.tools,
              options: request.options,
              messages: [
                { role: 'system', content: request.system ?? SYSTEM_PROMPT },
                ...request.messages,
              ],
            }),
          },
          60000,
        )
      },
      1,
      request.signal,
    )
  } catch (error) {
    throw networkError(error, 'Il motore locale non è raggiungibile. Riprova.')
  }

  if (!response.ok) {
    let detail = ''
    try {
      const body = (await response.json()) as { error?: string }
      detail = body.error ? ` ${body.error}` : ''
    } catch {
      /* ignore */
    }
    throw new Error(`Errore motore (${response.status}).${detail}`)
  }

  const data = (await response.json()) as {
    message?: { content?: string; tool_calls?: OllamaToolCall[] }
    eval_count?: number
    eval_duration?: number
    total_duration?: number
    error?: string
  }
  if (data.error) throw new Error(data.error)

  return {
    content: data.message?.content ?? '',
    evalCount: data.eval_count ?? 0,
    evalDuration: data.eval_duration ?? 0,
    totalDuration: data.total_duration ?? 0,
    toolCalls: Array.isArray(data.message?.tool_calls) ? data.message!.tool_calls! : [],
  }
}

export async function embed(texts: string[], signal?: AbortSignal): Promise<number[][] | null> {
  try {
    const response = await fetchWithTimeout(
      api('/embed'),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({ model: EMBED_MODEL, input: texts }),
      },
      20000,
    )
    if (!response.ok) return null
    const data = (await response.json()) as { embeddings?: number[][] }
    return data.embeddings ?? null
  } catch {
    return null
  }
}

export async function embedWithConfig(
  config: { baseUrl: string; apiKey?: string },
  texts: string[],
  signal?: AbortSignal,
): Promise<number[][] | null> {
  const base = config.baseUrl.trim().replace(/\/+$/, '')
  if (!base) return null
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    const token = config.apiKey?.trim()
    if (token) headers.Authorization = `Bearer ${token}`
    const response = await fetchWithTimeout(
      `${base}/embeddings`,
      {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify({ model: EMBED_MODEL, input: texts }),
      },
      20000,
    )
    if (!response.ok) return null
    const data = (await response.json()) as { data?: Array<{ embedding?: number[] }>; embeddings?: number[][] }
    if (Array.isArray(data.embeddings)) return data.embeddings
    if (Array.isArray(data.data)) return data.data.map((item) => item.embedding ?? [])
    return null
  } catch {
    return null
  }
}

export async function pullModel(
  name: string,
  onProgress: (progress: PullProgress) => void,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response
  try {
    response = await fetch(api('/pull'), {
      method: 'POST',
      headers: authJson(),
      signal,
      body: JSON.stringify({ name, stream: true }),
    })
  } catch (error) {
    throw networkError(error, 'Il motore locale non è raggiungibile.')
  }

  if (!response.ok) {
    let detail = ''
    try {
      const body = (await response.json()) as { error?: string }
      detail = body.error ? ` ${body.error}` : ''
    } catch {
      /* ignore */
    }
    throw new Error(`Download non riuscito (${response.status}).${detail}`)
  }

  const reader = response.body?.getReader()
  if (!reader) throw new Error('Streaming non disponibile.')

  const decoder = new TextDecoder()
  let buffer = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (!line.trim()) continue
      let chunk: { status?: string; completed?: number; total?: number; error?: string }
      try {
        chunk = JSON.parse(line) as typeof chunk
      } catch {
        continue
      }
      if (chunk.error) throw new Error(chunk.error)
      const percent =
        typeof chunk.completed === 'number' && typeof chunk.total === 'number' && chunk.total > 0
          ? Math.round((chunk.completed / chunk.total) * 100)
          : null
      onProgress({ status: chunk.status ?? 'Download…', percent })
    }
  }
}

export interface EngineStatus {
  provider: string
  status: 'stopped' | 'starting' | 'running' | 'error'
  model_id: string | null
  model_name: string | null
  context: number | null
  runtime_ready: boolean
  runtime_tag?: string | null
  data_dir?: string
  ram_gb?: number
  recommended_model?: string
  installed_chat?: string[]
  error?: string | null
}

export async function getEngineStatus(signal?: AbortSignal): Promise<EngineStatus | null> {
  try {
    const response = await withRetry(() => fetchWithTimeout(api('/engine/status'), { signal }, 5000), 1, signal)
    if (!response.ok) return null
    return (await response.json()) as EngineStatus
  } catch {
    return null
  }
}

export async function startEngine(modelId?: string): Promise<EngineStatus> {
  const response = await fetchWithTimeout(api('/engine/start'), {
    method: 'POST',
    headers: authJson(),
    body: JSON.stringify(modelId ? { model_id: modelId } : {}),
  }, 20000)
  const data = (await response.json().catch(() => ({}))) as EngineStatus & { error?: string }
  if (!response.ok) throw new Error(data.error || 'Impossibile avviare il motore.')
  return data
}

export async function stopEngine(): Promise<void> {
  await fetchWithTimeout(api('/engine/stop'), { method: 'POST', headers: authJson() }, 10000)
}

export async function downloadEngineRuntime(): Promise<void> {
  const response = await fetchWithTimeout(api('/engine/runtime/download'), { method: 'POST', headers: authJson() }, 20000)
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string }
    throw new Error(data.error || 'Download runtime non riuscito.')
  }
}
