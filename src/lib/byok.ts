import type { ChatRequest, CompletionResult, StreamResult } from './ollama'
import type { ChatStats } from './types'

export interface ByokConfig {
  baseUrl: string
  apiKey: string
  model: string
  kind?: 'byok' | 'selfhosted'
}

function normalizeBase(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

function headers(config: ByokConfig, streaming = false): HeadersInit {
  const h: Record<string, string> = { 'Content-Type': 'application/json' }
  if (streaming) h.Accept = 'text/event-stream'
  if (config.apiKey.trim()) h.Authorization = `Bearer ${config.apiKey.trim()}`
  return h
}

function toMessages(request: ChatRequest): { role: string; content: unknown }[] {
  const system = request.system ?? ''
  const out: { role: string; content: unknown }[] = []
  if (system) out.push({ role: 'system', content: system })
  for (const msg of request.messages) {
    if (msg.images && msg.images.length > 0) {
      out.push({
        role: msg.role,
        content: [
          { type: 'text', text: msg.content },
          ...msg.images.map((img) => ({
            type: 'image_url',
            image_url: { url: img.startsWith('data:') ? img : `data:image/jpeg;base64,${img}` },
          })),
        ],
      })
    } else {
      out.push({ role: msg.role, content: msg.content })
    }
  }
  return out
}

function extractDeltaText(delta: unknown): string {
  if (typeof delta === 'string') return delta
  if (Array.isArray(delta)) {
    return delta
      .map((part) => {
        if (!part || typeof part !== 'object') return ''
        const p = part as { type?: string; text?: string }
        return p.type === 'text' && typeof p.text === 'string' ? p.text : ''
      })
      .join('')
  }
  return ''
}

export async function streamByok(config: ByokConfig, request: ChatRequest): Promise<StreamResult> {
  const url = `${normalizeBase(config.baseUrl)}/chat/completions`
  const body = {
    model: config.model,
    messages: toMessages(request),
    stream: true,
    temperature: request.options?.temperature ?? 0.7,
    max_tokens: typeof request.options?.num_predict === 'number' ? request.options.num_predict : undefined,
  }

  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: headers(config, true),
      body: JSON.stringify(body),
      signal: request.signal,
    })
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error
    const err = new Error(config.kind === 'selfhosted' ? 'error.selfhostedUnreachable' : 'error.byokUnreachable')
    ;(err as Error & { code?: string }).code = err.message
    throw err
  }

  if (!response.ok) {
    let detail = ''
    try {
      const data = (await response.json()) as { error?: { message?: string } | string }
      const err = (data as { error?: { message?: string } | string }).error
      detail = typeof err === 'string' ? err : err?.message ?? ''
    } catch {
      detail = response.statusText
    }
    const prefix = config.kind === 'selfhosted' ? 'error.serverPrefix' : 'error.providerPrefix'
    const err = new Error(`${prefix}|${response.status}|${detail}`)
    ;(err as Error & { code?: string }).code = prefix
    throw err
  }

  const reader = response.body?.getReader()
  if (!reader) {
    const err = new Error('error.streamingUnavailable')
    ;(err as Error & { code?: string }).code = err.message
    throw err
  }

  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  let thinking = ''
  let stats: ChatStats | null = null
  let promptTokens = 0
  let generatedTokens = 0

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed || !trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      if (!payload || payload === '[DONE]') continue
      let chunk: {
        choices?: Array<{ delta?: { content?: unknown; reasoning_content?: string; reasoning?: string }; finish_reason?: string | null }>
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
        error?: { message?: string } | string
      }
      try {
        chunk = JSON.parse(payload)
      } catch {
        continue
      }
      if (chunk.error) {
        const err = chunk.error
        throw new Error(typeof err === 'string' ? err : err.message || 'Errore provider.')
      }
      const delta = chunk.choices?.[0]?.delta
      if (delta) {
        const reasoning = (delta.reasoning_content ?? delta.reasoning ?? '')
        if (reasoning) {
          thinking += reasoning
          request.onThinking?.(thinking)
        }
        const token = extractDeltaText(delta.content)
        if (token) {
          content += token
          request.onContent?.(content)
        }
      }
      if (chunk.usage) {
        promptTokens = chunk.usage.prompt_tokens ?? promptTokens
        generatedTokens = chunk.usage.completion_tokens ?? generatedTokens
      }
      if (chunk.choices?.[0]?.finish_reason) {
        stats = {
          promptTokens,
          generatedTokens,
          evalDuration: 0,
          promptEvalDuration: 0,
          totalDuration: 0,
          doneReason: chunk.choices[0].finish_reason ?? undefined,
        }
      }
    }
  }

  return { content, thinking, stats }
}

export async function completeByok(config: ByokConfig, request: ChatRequest): Promise<CompletionResult> {
  const url = `${normalizeBase(config.baseUrl)}/chat/completions`
  const body: Record<string, unknown> = {
    model: config.model,
    messages: toMessages(request),
    stream: false,
    temperature: request.options?.temperature ?? 0.7,
    max_tokens: typeof request.options?.num_predict === 'number' ? request.options.num_predict : undefined,
  }
  if (request.format === 'json') {
    body.response_format = { type: 'json_object' }
  }

  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: headers(config),
      body: JSON.stringify(body),
      signal: request.signal,
    })
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') throw error
    const err = new Error(config.kind === 'selfhosted' ? 'error.selfhostedUnreachable' : 'error.byokUnreachable')
    ;(err as Error & { code?: string }).code = err.message
    throw err
  }

  if (!response.ok) {
    let detail = ''
    try {
      const data = (await response.json()) as { error?: { message?: string } | string }
      const err = (data as { error?: { message?: string } | string }).error
      detail = typeof err === 'string' ? err : err?.message ?? ''
    } catch {
      detail = response.statusText
    }
    const prefix = config.kind === 'selfhosted' ? 'error.serverPrefix' : 'error.providerPrefix'
    const err = new Error(`${prefix}|${response.status}|${detail}`)
    ;(err as Error & { code?: string }).code = prefix
    throw err
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: unknown; tool_calls?: unknown[] } }>
    usage?: { prompt_tokens?: number; completion_tokens?: number }
    error?: { message?: string } | string
  }
  if (data.error) {
    const err = data.error
    throw new Error(typeof err === 'string' ? err : err.message || 'Errore provider.')
  }
  const message = data.choices?.[0]?.message
  const content = extractDeltaText(message?.content)
  return {
    content,
    evalCount: data.usage?.completion_tokens ?? 0,
    evalDuration: 0,
    totalDuration: 0,
    toolCalls: [],
  }
}

export async function checkByok(config: ByokConfig): Promise<boolean> {
  const url = `${normalizeBase(config.baseUrl)}/models`
  try {
    const response = await fetch(url, { headers: headers(config), signal: AbortSignal.timeout(5000) })
    return response.ok
  } catch {
    return false
  }
}
