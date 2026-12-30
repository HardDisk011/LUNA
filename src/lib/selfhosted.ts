import type { ByokConfig } from './byok'
import type { OllamaModel } from './ollama'
import type { ChatSettings } from './settings'

export const SELFHOSTED_DEFAULT_PORT = '3210'

/**
 * Accepts `192.168.1.10`, `192.168.1.10:3210`, `http://192.168.1.10:3210/v1`,
 * `https://example.com/luna/v1`, IPv6 literals, or an https URL, and returns a
 * clean base URL (origin + optional reverse-proxy path, without trailing `/v1`).
 */
export function normalizeSelfhostedHost(input: string): string {
  let raw = input.trim()
  if (!raw) return ''
  if (!/^https?:\/\//i.test(raw)) raw = `http://${raw}`
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('Indirizzo server non valido. Esempio: 192.168.1.10:3210')
  }
  if (!url.hostname) throw new Error('Indirizzo server non valido. Esempio: 192.168.1.10:3210')
  let pathname = url.pathname.replace(/\/+$/, '').replace(/\/v1$/i, '')
  if (pathname === '/') pathname = ''
  const hasPath = pathname.length > 0
  if (!url.port && url.protocol === 'http:' && !hasPath) {
    const host = url.hostname.includes(':') ? `[${url.hostname}]` : url.hostname
    url.host = `${host}:${SELFHOSTED_DEFAULT_PORT}`
  }
  return `${url.origin}${pathname}`
}

function authHeaders(settings: ChatSettings): Record<string, string> {
  const token = settings.selfhostedToken?.trim()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function fetchWithTimeout(url: string, ms = 4000, headers?: Record<string, string>): Promise<Response> {
  const controller = new AbortController()
  const timer = globalThis.setTimeout(() => controller.abort(), ms)
  try {
    return await fetch(url, { signal: controller.signal, headers })
  } finally {
    globalThis.clearTimeout(timer)
  }
}

export function selfhostedConfig(settings: ChatSettings, modelOverride?: string): ByokConfig {
  const origin = normalizeSelfhostedHost(settings.selfhostedHost)
  if (!origin) throw new Error('Inserisci l’IP del tuo server nelle Impostazioni.')
  return {
    baseUrl: `${origin}/v1`,
    apiKey: settings.selfhostedToken?.trim() || '',
    model: modelOverride || settings.selfhostedModel || '',
    kind: 'selfhosted',
  }
}

export async function checkSelfhosted(settings: ChatSettings): Promise<boolean> {
  let origin: string
  try {
    origin = normalizeSelfhostedHost(settings.selfhostedHost)
  } catch {
    return false
  }
  if (!origin) return false
  const headers = authHeaders(settings)
  try {
    const health = await fetchWithTimeout(`${origin}/health`, 4000, headers)
    if (health.ok) return true
    if (health.status !== 404) return false
  } catch {
    return false
  }
  // Plain Ollama / OpenAI-compatible servers may not expose /health.
  try {
    const models = await fetchWithTimeout(`${origin}/v1/models`, 4000, headers)
    return models.ok
  } catch {
    return false
  }
}

export async function listSelfhostedModels(settings: ChatSettings): Promise<OllamaModel[]> {
  let origin: string
  try {
    origin = normalizeSelfhostedHost(settings.selfhostedHost)
  } catch {
    return []
  }
  if (!origin) return []
  const headers = authHeaders(settings)
  try {
    const response = await fetchWithTimeout(`${origin}/v1/models`, 4000, headers)
    if (response.ok) {
      const data = (await response.json()) as { data?: Array<{ id?: string }> }
      const names = (data.data ?? []).map((item) => item.id).filter((id): id is string => Boolean(id))
      if (names.length) return names.map((name) => ({ name, size: 0, modified: '' }))
    }
  } catch {
    // Fall back to Ollama's native tag endpoint.
  }
  try {
    const response = await fetchWithTimeout(`${origin}/api/tags`, 4000, headers)
    if (!response.ok) return []
    const data = (await response.json()) as { models?: Array<{ name?: string; size?: number; modified_at?: string }> }
    return (data.models ?? [])
      .map((model) => ({
        name: model.name ?? '',
        size: model.size ?? 0,
        modified: model.modified_at ?? '',
      }))
      .filter((model) => Boolean(model.name))
  } catch {
    return []
  }
}
