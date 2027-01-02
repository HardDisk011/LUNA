import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_SETTINGS, type ChatSettings } from './settings'
import {
  planSync,
  readKnown,
  syncTarget,
  syncWorkspace,
  writeKnown,
  type SyncSnapshot,
  type Workspace,
} from './sync'

class MemoryStorage {
  store = new Map<string, string>()
  getItem(key: string) { return this.store.has(key) ? this.store.get(key)! : null }
  setItem(key: string, value: string) { this.store.set(key, value) }
  removeItem(key: string) { this.store.delete(key) }
  clear() { this.store.clear() }
}

const settings = (overrides: Partial<ChatSettings> = {}): ChatSettings => ({
  ...DEFAULT_SETTINGS,
  ...overrides,
})

const emptySnapshot = (overrides: Partial<SyncSnapshot> = {}): SyncSnapshot => ({
  rev: 1,
  sessions: [],
  notes: [],
  cards: [],
  tombstones: { sessions: [], notes: [], cards: [] },
  ...overrides,
})

const emptyWorkspace = (overrides: Partial<Workspace> = {}): Workspace => ({
  sessions: [],
  notes: [],
  cards: [],
  ...overrides,
})

const noKnown = () => ({ sessions: [], notes: [], cards: [] })

beforeEach(() => {
  // @ts-expect-error test shim
  globalThis.localStorage = new MemoryStorage()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('syncTarget', () => {
  it('returns the normalized origin and token only for selfhosted', () => {
    expect(syncTarget(settings({ provider: 'selfhosted', selfhostedHost: '192.168.1.10', selfhostedToken: 'abc' })))
      .toEqual({ origin: 'http://192.168.1.10:3210', token: 'abc' })
    expect(syncTarget(settings({ provider: 'byok', selfhostedHost: '192.168.1.10' }))).toBeNull()
    expect(syncTarget(settings({ provider: 'selfhosted', selfhostedHost: '' }))).toBeNull()
    expect(syncTarget(settings({ provider: 'selfhosted', selfhostedHost: 'http://' }))).toBeNull()
  })
})

describe('planSync', () => {
  it('pulls newer remote items and pushes newer local items', () => {
    const local = emptyWorkspace({
      sessions: [
        { id: 's1', title: 'Local', updatedAt: 2000, messages: [], files: [] },
        { id: 's2', title: 'Stale', updatedAt: 1000, messages: [], files: [] },
      ],
      notes: [{ id: 'n1', title: 'Note', body: '', tags: [], createdAt: 1000, updatedAt: 500 }],
    })
    const remote = emptySnapshot({
      rev: 7,
      sessions: [{ id: 's2', title: 'Remote', updatedAt: 1500 }],
      notes: [{ id: 'n1', title: 'Remote note', body: 'hi', updatedAt: 900 }],
      cards: [{ id: 'c1', front: 'a', back: 'b', updatedAt: 100 }],
    })
    const plan = planSync(local, remote, noKnown())
    expect(plan.pulled).toBe(3)
    expect(plan.pushed).toBe(1)
    expect(plan.push.items?.sessions?.[0].id).toBe('s1')
    expect(plan.local.sessions.map((s) => [s.id, s.title])).toEqual([['s1', 'Local'], ['s2', 'Remote']])
    expect(plan.local.notes[0].title).toBe('Remote note')
    expect(plan.local.cards[0].id).toBe('c1')
    expect(plan.push.items?.notes).toBeUndefined()
  })

  it('propagates remote tombstones and turns local deletions into tombstones', () => {
    const local = emptyWorkspace({
      sessions: [{ id: 's1', title: 'Still here', updatedAt: 1000, messages: [], files: [] }],
    })
    const remote = emptySnapshot({
      rev: 9,
      tombstones: { sessions: [{ id: 's1', updatedAt: 2000 }], notes: [], cards: [] },
    })
    const plan = planSync(local, remote, { sessions: ['s1', 's2'], notes: [], cards: [] })
    expect(plan.local.sessions).toEqual([])
    expect(plan.push.deleted?.sessions).toEqual(['s2'])
    expect(plan.push.items?.sessions).toBeUndefined()
  })

  it('does not resurrect an item deleted remotely by an older local write', () => {
    const local = emptyWorkspace({
      sessions: [{ id: 's1', title: 'Zombie', updatedAt: 1500, messages: [], files: [] }],
    })
    const remote = emptySnapshot({
      rev: 10,
      tombstones: { sessions: [{ id: 's1', updatedAt: 2000 }], notes: [], cards: [] },
    })
    expect(planSync(local, remote, noKnown()).push).toEqual({})
  })
})

describe('syncWorkspace', () => {
  function mockServer(initial: SyncSnapshot) {
    let state = initial
    const calls: Array<{ method: string; url: string; body?: unknown; auth?: string }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      calls.push({
        method: init?.method ?? 'GET',
        url,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
        auth: headers.get('Authorization') ?? undefined,
      })
      if (url.endsWith('/api/state') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { items?: Record<string, unknown[]>; deleted?: Record<string, string[]> }
        for (const [collection, entries] of Object.entries(body.items ?? {})) {
          const key = collection as 'sessions' | 'notes' | 'cards'
          const incoming = entries as Array<{ id: string; updatedAt: number }>
          const next = (state[key] as Array<{ id: string; updatedAt: number }>).filter(
            (item) => !incoming.some((newItem) => newItem.id === item.id),
          )
          state = { ...state, rev: state.rev + 1, [key]: [...next, ...incoming] }
        }
        return new Response(JSON.stringify(state), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response(JSON.stringify(state), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }))
    return { calls, getState: () => state }
  }

  it('pushes local chats to the server and pulls them on another device', async () => {
    const server = mockServer(emptySnapshot({ rev: 0 }))
    const cfg = settings({ provider: 'selfhosted', selfhostedHost: '192.168.1.10:3210', selfhostedToken: 'tok' })
    localStorage.setItem('luna-sessions-v1', JSON.stringify([
      { id: 's1', title: 'Desktop chat', updatedAt: 1000, messages: [{ role: 'user', content: 'ciao' }], files: [] },
    ]))
    localStorage.setItem('luna-notes-v1', JSON.stringify([
      { id: 'n1', title: 'Nota', body: 'testo', tags: [], createdAt: 1000, updatedAt: 1000 },
    ]))

    const first = await syncWorkspace(cfg)
    expect(first.ok).toBe(true)
    expect(first.pushed).toBe(2)
    expect(server.calls[0].auth).toBe('Bearer tok')
    expect(server.getState().sessions[0].id).toBe('s1')
    expect(readKnown({ origin: 'http://192.168.1.10:3210', token: 'tok' }).sessions).toEqual(['s1'])

    // Simulate a second device with empty local storage.
    localStorage.clear()
    const second = await syncWorkspace(cfg)
    expect(second.ok).toBe(true)
    expect(second.pulled).toBe(2)
    expect(localStorage.getItem('luna-sessions-v1')).toContain('Desktop chat')
    expect(localStorage.getItem('luna-notes-v1')).toContain('Nota')
  })

  it('reports auth errors without crashing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })))
    const result = await syncWorkspace(settings({ provider: 'selfhosted', selfhostedHost: '192.168.1.10' }))
    expect(result).toMatchObject({ ok: false, error: 'syncUnauthorized' })
  })

  it('records known ids from a snapshot', () => {
    writeKnown(emptySnapshot({ sessions: [{ id: 's1', updatedAt: 1 }], notes: [{ id: 'n1', updatedAt: 1 }] }))
    expect(readKnown()).toEqual({ sessions: ['s1'], notes: ['n1'], cards: [] })
  })
})
