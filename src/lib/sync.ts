import { loadNotes, saveNotes, type Note } from './notes'
import { normalizeSelfhostedHost } from './selfhosted'
import type { ChatSettings } from './settings'
import {
  deleteSessionRecord,
  deserializeSession,
  loadSessions,
  saveSession,
  serializeSession,
  type SerializedSession,
} from './sessions'
import { loadCards, saveCards, type SRSCard } from './srs'

export const SYNC_COLLECTIONS = ['sessions', 'notes', 'cards'] as const
export type SyncCollection = (typeof SYNC_COLLECTIONS)[number]
export type SyncRecord = Record<string, unknown> & { id: string; updatedAt?: number }

export interface SyncSnapshot {
  rev: number
  updatedAt?: number
  sessions: SyncRecord[]
  notes: SyncRecord[]
  cards: SyncRecord[]
  tombstones?: Partial<Record<SyncCollection, Array<{ id: string; updatedAt: number }>>>
  stats?: Record<string, number>
  applied?: number
}

export interface SyncPayload {
  items?: Partial<Record<SyncCollection, SyncRecord[]>>
  deleted?: Partial<Record<SyncCollection, string[]>>
}

export interface SyncTarget {
  origin: string
  token: string
}

export interface Workspace {
  sessions: SerializedSession[]
  notes: Note[]
  cards: SRSCard[]
}

export interface SyncResult {
  ok: boolean
  rev: number
  pushed: number
  pulled: number
  error?: string
}

const KNOWN_KEY = 'luna-sync-known-v1'

export function syncTarget(settings: ChatSettings): SyncTarget | null {
  if (settings.provider !== 'selfhosted' || !settings.selfhostedHost.trim()) return null
  try {
    return {
      origin: normalizeSelfhostedHost(settings.selfhostedHost),
      token: settings.selfhostedToken.trim(),
    }
  } catch {
    return null
  }
}

function headers(target: SyncTarget): Record<string, string> {
  const out: Record<string, string> = { Accept: 'application/json' }
  if (target.token) out.Authorization = `Bearer ${target.token}`
  return out
}

async function request(url: string, init: RequestInit, ms = 8000): Promise<Response> {
  const controller = new AbortController()
  const timer = globalThis.setTimeout(() => controller.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch {
    throw new Error('syncUnreachable')
  } finally {
    globalThis.clearTimeout(timer)
  }
}

async function parseSnapshot(response: Response): Promise<SyncSnapshot> {
  if (response.status === 401 || response.status === 403) throw new Error('syncUnauthorized')
  if (response.status === 404) throw new Error('syncUnsupported')
  if (!response.ok) throw new Error(`syncHttp:${response.status}`)
  try {
    const data = (await response.json()) as Partial<SyncSnapshot>
    if (!data || typeof data !== 'object' || typeof data.rev !== 'number') throw new Error('syncInvalid')
    return {
      rev: data.rev,
      updatedAt: data.updatedAt,
      sessions: Array.isArray(data.sessions) ? (data.sessions as SyncRecord[]) : [],
      notes: Array.isArray(data.notes) ? (data.notes as SyncRecord[]) : [],
      cards: Array.isArray(data.cards) ? (data.cards as SyncRecord[]) : [],
      tombstones: data.tombstones ?? {},
      stats: data.stats,
      applied: data.applied,
    }
  } catch (caught) {
    throw caught instanceof Error && caught.message.startsWith('sync') ? caught : new Error('syncInvalid')
  }
}

export async function fetchState(target: SyncTarget): Promise<SyncSnapshot> {
  const response = await request(`${target.origin}/api/state`, { method: 'GET', headers: headers(target) })
  return parseSnapshot(response)
}

export async function mergeState(target: SyncTarget, payload: SyncPayload): Promise<SyncSnapshot> {
  const response = await request(`${target.origin}/api/state`, {
    method: 'POST',
    headers: { ...headers(target), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }, 15000)
  return parseSnapshot(response)
}

const knownKey = (target?: SyncTarget) => (target ? `${KNOWN_KEY}:${target.origin}` : KNOWN_KEY)

export function readKnown(target?: SyncTarget): Record<SyncCollection, string[]> {
  const empty: Record<SyncCollection, string[]> = { sessions: [], notes: [], cards: [] }
  try {
    const raw = localStorage.getItem(knownKey(target))
    if (!raw) return empty
    const parsed = JSON.parse(raw) as Partial<Record<SyncCollection, unknown>>
    for (const collection of SYNC_COLLECTIONS) {
      const ids = parsed[collection]
      if (Array.isArray(ids)) empty[collection] = ids.filter((id): id is string => typeof id === 'string')
    }
    return empty
  } catch {
    return empty
  }
}

export function writeKnown(snapshot: SyncSnapshot, target?: SyncTarget): void {
  const known: Record<SyncCollection, string[]> = {
    sessions: snapshot.sessions.map((item) => item.id).filter(Boolean),
    notes: snapshot.notes.map((item) => item.id).filter(Boolean),
    cards: snapshot.cards.map((item) => item.id).filter(Boolean),
  }
  try {
    localStorage.setItem(knownKey(target), JSON.stringify(known))
  } catch {
    return
  }
}

export function updatedAtOf(record: SyncRecord | Note | SRSCard | undefined): number {
  const value = record && typeof record.updatedAt === 'number' ? record.updatedAt : 0
  return Number.isFinite(value) ? value : 0
}

export function planSync(
  local: Workspace,
  remote: SyncSnapshot,
  known: Record<SyncCollection, string[]>,
): { local: Workspace; push: SyncPayload; pulled: number; pushed: number } {
  const next: Workspace = { sessions: [], notes: [], cards: [] }
  const items: Partial<Record<SyncCollection, SyncRecord[]>> = {}
  const deleted: Partial<Record<SyncCollection, string[]>> = {}
  let pulled = 0
  let pushed = 0

  for (const collection of SYNC_COLLECTIONS) {
    const remoteLive = new Map<string, SyncRecord>()
    for (const record of remote[collection] ?? []) {
      if (record && typeof record.id === 'string') remoteLive.set(record.id, record)
    }
    const tombstones = new Map<string, number>()
    for (const tomb of remote.tombstones?.[collection] ?? []) {
      if (tomb && typeof tomb.id === 'string' && typeof tomb.updatedAt === 'number') {
        tombstones.set(tomb.id, tomb.updatedAt)
      }
    }
    const localItems = (local[collection] ?? []) as unknown as SyncRecord[]
    const localMap = new Map<string, SyncRecord>()
    for (const record of localItems) {
      if (record && typeof record.id === 'string') localMap.set(record.id, record)
    }
    const merged = new Map<string, SyncRecord>(localMap)

    for (const [id, record] of remoteLive) {
      const current = localMap.get(id)
      const ts = tombstones.get(id)
      if (ts !== undefined && ts >= updatedAtOf(record)) {
        merged.delete(id)
        pulled += 1
      } else if (!current || updatedAtOf(record) > updatedAtOf(current)) {
        merged.set(id, record)
        pulled += 1
      }
    }
    for (const [id, ts] of tombstones) {
      const current = merged.get(id)
      if (current && ts >= updatedAtOf(current)) {
        merged.delete(id)
        pulled += 1
      }
    }

    const pushItems: SyncRecord[] = []
    for (const [id, record] of localMap) {
      const ts = tombstones.get(id)
      if (ts !== undefined && ts >= updatedAtOf(record)) continue
      const server = remoteLive.get(id)
      if (!server || updatedAtOf(record) > updatedAtOf(server)) {
        pushItems.push(record)
        pushed += 1
      }
    }
    const pushDeleted: string[] = []
    for (const id of known[collection] ?? []) {
      if (!localMap.has(id) && !tombstones.has(id)) {
        pushDeleted.push(id)
        pushed += 1
      }
    }
    if (pushItems.length) items[collection] = pushItems
    if (pushDeleted.length) deleted[collection] = pushDeleted
    ;(next as unknown as Record<SyncCollection, SyncRecord[]>)[collection] = Array.from(merged.values()).sort(
      (a, b) => updatedAtOf(b) - updatedAtOf(a),
    )
  }

  const push: SyncPayload = {}
  if (Object.keys(items).length) push.items = items
  if (Object.keys(deleted).length) push.deleted = deleted
  return { local: next, push, pulled, pushed }
}

export async function readWorkspace(): Promise<Workspace> {
  const [sessions, notes, cards] = await Promise.all([
    loadSessions().then((items) => Promise.all(items.map(serializeSession))),
    Promise.resolve(loadNotes()),
    Promise.resolve(loadCards()),
  ])
  return { sessions, notes, cards }
}

export async function writeWorkspace(current: Workspace, next: Workspace): Promise<void> {
  const before = new Set(current.sessions.map((session) => session.id))
  const after = new Map(next.sessions.map((session) => [session.id, session]))
  for (const id of before) {
    if (!after.has(id)) await deleteSessionRecord(id)
  }
  for (const session of after.values()) {
    const previous = current.sessions.find((item) => item.id === session.id)
    if (!previous || JSON.stringify(previous) !== JSON.stringify(session)) {
      await saveSession(deserializeSession(session))
    }
  }
  saveNotes(next.notes as Note[])
  saveCards(next.cards as SRSCard[])
}

export async function syncWorkspace(settings: ChatSettings): Promise<SyncResult> {
  const target = syncTarget(settings)
  if (!target) return { ok: false, rev: 0, pushed: 0, pulled: 0, error: 'syncDisabled' }
  try {
    const known = readKnown(target)
    const remote = await fetchState(target)
    const current = await readWorkspace()
    const plan = planSync(current, remote, known)
    await writeWorkspace(current, plan.local)

    let final = remote
    let pushed = 0
    if (plan.push.items || plan.push.deleted) {
      final = await mergeState(target, plan.push)
      pushed = plan.pushed
      const afterPush = await readWorkspace()
      const converge = planSync(afterPush, final, known)
      await writeWorkspace(afterPush, converge.local)
    }
    writeKnown(final, target)
    return { ok: true, rev: final.rev, pushed, pulled: plan.pulled }
  } catch (caught) {
    return {
      ok: false,
      rev: 0,
      pushed: 0,
      pulled: 0,
      error: caught instanceof Error ? caught.message : 'syncUnreachable',
    }
  }
}
