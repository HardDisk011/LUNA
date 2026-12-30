import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  SELFHOSTED_DEFAULT_PORT,
  checkSelfhosted,
  listSelfhostedModels,
  normalizeSelfhostedHost,
  selfhostedConfig,
} from './selfhosted'
import { DEFAULT_SETTINGS, type ChatSettings } from './settings'

const makeSettings = (overrides: Partial<ChatSettings> = {}): ChatSettings => ({
  ...DEFAULT_SETTINGS,
  ...overrides,
})

type Route = { status?: number; body?: unknown }
function mockFetch(routes: Record<string, Route>) {
  const calls: Array<{ url: string; headers?: HeadersInit }> = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: init?.headers })
    const route = routes[url]
    if (!route) return new Response(null, { status: 404 })
    return new Response(route.body === undefined ? null : JSON.stringify(route.body), {
      status: route.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }))
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('normalizeSelfhostedHost', () => {
  it('adds http and the default port to a bare IP', () => {
    expect(normalizeSelfhostedHost('192.168.1.10')).toBe(`http://192.168.1.10:${SELFHOSTED_DEFAULT_PORT}`)
  })

  it('preserves an explicit port', () => {
    expect(normalizeSelfhostedHost('192.168.1.10:8080')).toBe('http://192.168.1.10:8080')
  })

  it('strips /v1 and trailing slashes from a full URL', () => {
    expect(normalizeSelfhostedHost('http://192.168.1.10:11434/v1/')).toBe('http://192.168.1.10:11434')
    expect(normalizeSelfhostedHost('https://luna.local/v1')).toBe('https://luna.local')
  })

  it('handles IPv6 literals', () => {
    expect(normalizeSelfhostedHost('[fe80::1]:3210')).toBe('http://[fe80::1]:3210')
  })

  it('preserves reverse-proxy subpaths', () => {
    expect(normalizeSelfhostedHost('https://luna.example.com/ai/v1/')).toBe('https://luna.example.com/ai')
    expect(normalizeSelfhostedHost('https://luna.example.com/ai')).toBe('https://luna.example.com/ai')
  })

  it('rejects malformed addresses', () => {
    expect(() => normalizeSelfhostedHost('http://')).toThrow(/non valido/)
  })
})

describe('selfhostedConfig', () => {
  it('builds the OpenAI-compatible endpoint and forwards the optional token', () => {
    const config = selfhostedConfig(makeSettings({
      selfhostedHost: '192.168.1.10:3210',
      selfhostedToken: 'secret-token',
      selfhostedModel: 'qwen2.5:3b',
    }))
    expect(config).toEqual({
      baseUrl: 'http://192.168.1.10:3210/v1',
      apiKey: 'secret-token',
      model: 'qwen2.5:3b',
      kind: 'selfhosted',
    })
  })

  it('allows a per-request model override', () => {
    const config = selfhostedConfig(makeSettings({
      selfhostedHost: '192.168.1.10',
      selfhostedModel: 'qwen2.5:3b',
    }), 'llama3.2:1b')
    expect(config.model).toBe('llama3.2:1b')
    expect(config.apiKey).toBe('')
  })

  it('throws on an empty host', () => {
    expect(() => selfhostedConfig(makeSettings())).toThrow(/IP del tuo server/)
  })
})

describe('checkSelfhosted', () => {
  it('checks /health and sends the bearer token when configured', async () => {
    const calls = mockFetch({
      'http://192.168.1.10:3210/health': { body: { status: 'ok' } },
    })
    expect(await checkSelfhosted(makeSettings({
      selfhostedHost: '192.168.1.10',
      selfhostedToken: 'abc',
    }))).toBe(true)
    expect(calls[0].headers).toEqual({ Authorization: 'Bearer abc' })
  })

  it('falls back to /v1/models when /health is 404', async () => {
    const calls = mockFetch({
      'http://192.168.1.10:11434/health': { status: 404 },
      'http://192.168.1.10:11434/v1/models': { body: { data: [] } },
    })
    expect(await checkSelfhosted(makeSettings({ selfhostedHost: '192.168.1.10:11434' }))).toBe(true)
    expect(calls.map((call) => call.url)).toEqual([
      'http://192.168.1.10:11434/health',
      'http://192.168.1.10:11434/v1/models',
    ])
  })

  it('returns false on degraded health and on invalid hosts without throwing', async () => {
    mockFetch({ 'http://192.168.1.10:3210/health': { status: 503 } })
    expect(await checkSelfhosted(makeSettings({ selfhostedHost: '192.168.1.10' }))).toBe(false)
    expect(await checkSelfhosted(makeSettings({ selfhostedHost: 'http://' }))).toBe(false)
  })
})

describe('listSelfhostedModels', () => {
  it('reads OpenAI-style model ids and forwards the token', async () => {
    const calls = mockFetch({
      'http://192.168.1.10:3210/v1/models': {
        body: { data: [{ id: 'qwen2.5:3b' }, { id: 'llama3.2:1b' }] },
      },
    })
    const models = await listSelfhostedModels(makeSettings({
      selfhostedHost: '192.168.1.10',
      selfhostedToken: 'abc',
    }))
    expect(models.map((model) => model.name)).toEqual(['qwen2.5:3b', 'llama3.2:1b'])
    expect(calls[0].headers).toEqual({ Authorization: 'Bearer abc' })
  })

  it('falls back to Ollama /api/tags', async () => {
    mockFetch({
      'http://192.168.1.10:11434/v1/models': { status: 404 },
      'http://192.168.1.10:11434/api/tags': {
        body: { models: [{ name: 'mistral:7b', size: 1234, modified_at: '2026-01-01' }] },
      },
    })
    expect(await listSelfhostedModels(makeSettings({ selfhostedHost: '192.168.1.10:11434' }))).toEqual([
      { name: 'mistral:7b', size: 1234, modified: '2026-01-01' },
    ])
  })

  it('returns an empty list for invalid hosts', async () => {
    expect(await listSelfhostedModels(makeSettings({ selfhostedHost: 'http://' }))).toEqual([])
  })
})
