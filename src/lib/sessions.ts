import type { ChatMessage, ContextFile, ContextImage } from './types'

export interface ChatSession {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  model: string
  messages: ChatMessage[]
  files: ContextFile[]
  images: ContextImage[]
  summary: string
  facts: string[]
  tags: string[]
}

interface SerializedFile {
  name: string
  text: string
  source?: { type: string; data: string }
}

interface SerializedSession extends Omit<ChatSession, 'files'> {
  files: SerializedFile[]
}

const DB_NAME = 'luna-db'
const DB_VERSION = 1
const STORE = 'sessions'
const CURRENT_KEY = 'luna-current-session-v1'
const LEGACY_KEY = 'luna-sessions-v1'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'id' })
          store.createIndex('updatedAt', 'updatedAt')
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }
  return dbPromise
}

const run = <T>(db: IDBDatabase, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(STORE, mode)
    const request = action(transaction.objectStore(STORE))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const normalizeFiles = (files: unknown): ContextFile[] => {
  if (!Array.isArray(files)) return []
  return files
    .filter((file): file is ContextFile => Boolean(file) && typeof file.name === 'string' && typeof file.text === 'string')
    .map((file) => ({
      name: file.name,
      text: file.text,
      source: file.source instanceof Blob ? file.source : undefined,
    }))
}

const normalizeSession = (raw: Partial<ChatSession>): ChatSession => {
  const now = Date.now()
  return {
    id: typeof raw.id === 'string' ? raw.id : createSession('').id,
    title: typeof raw.title === 'string' && raw.title ? raw.title : 'Nuova chat',
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now,
    model: typeof raw.model === 'string' ? raw.model : '',
    messages: Array.isArray(raw.messages) ? raw.messages : [],
    files: normalizeFiles(raw.files),
    images: Array.isArray(raw.images) ? raw.images : [],
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    facts: Array.isArray(raw.facts) ? raw.facts.filter((fact): fact is string => typeof fact === 'string') : [],
    tags: Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 12) : [],
  }
}

export function createSession(model: string): ChatSession {
  const now = Date.now()
  return {
    id: globalThis.crypto?.randomUUID?.() ?? `${now}-${Math.random().toString(16).slice(2)}`,
    title: 'Nuova chat',
    createdAt: now,
    updatedAt: now,
    model,
    messages: [],
    files: [],
    images: [],
    summary: '',
    facts: [],
    tags: [],
  }
}

export function sessionTitle(messages: ChatMessage[]): string {
  const first = messages.find((m) => m.role === 'user' && m.content.trim())
  if (!first) return 'Nuova chat'
  const text = first.content.replace(/\s+/g, ' ').trim()
  return text.length > 46 ? `${text.slice(0, 46)}…` : text
}

const readLegacy = (): ChatSession[] => {
  try {
    const raw = localStorage.getItem(LEGACY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Partial<ChatSession>[]
    return Array.isArray(parsed) ? parsed.map(normalizeSession) : []
  } catch {
    return []
  }
}

const stripSources = (session: ChatSession): ChatSession => ({
  ...session,
  files: session.files.map((file) => ({ name: file.name, text: file.text })),
})

const writeLegacy = (sessions: ChatSession[]) => {
  try {
    localStorage.setItem(LEGACY_KEY, JSON.stringify(sessions.map(stripSources)))
  } catch {
    return
  }
}

export async function loadSessions(): Promise<ChatSession[]> {
  try {
    const db = await openDb()
    const stored = await run<ChatSession[]>(db, 'readonly', (store) => store.getAll() as IDBRequest<ChatSession[]>)
    if (stored.length) {
      return stored.map(normalizeSession).sort((a, b) => b.updatedAt - a.updatedAt)
    }
    const legacy = readLegacy()
    if (legacy.length) {
      await Promise.all(legacy.map((session) => saveSession(session)))
      localStorage.removeItem(LEGACY_KEY)
      return legacy.sort((a, b) => b.updatedAt - a.updatedAt)
    }
    return []
  } catch {
    return readLegacy().sort((a, b) => b.updatedAt - a.updatedAt)
  }
}

export async function saveSession(session: ChatSession): Promise<void> {
  try {
    const db = await openDb()
    await run(db, 'readwrite', (store) => store.put(session) as IDBRequest<IDBValidKey>)
  } catch {
    const sessions = readLegacy().filter((item) => item.id !== session.id)
    writeLegacy([session, ...sessions])
  }
}

export async function deleteSessionRecord(id: string): Promise<void> {
  try {
    const db = await openDb()
    await run(db, 'readwrite', (store) => store.delete(id) as IDBRequest<undefined>)
  } catch {
    writeLegacy(readLegacy().filter((session) => session.id !== id))
  }
}

export function loadCurrentSessionId(): string | null {
  try {
    return localStorage.getItem(CURRENT_KEY)
  } catch {
    return null
  }
}

export function saveCurrentSessionId(id: string): void {
  try {
    localStorage.setItem(CURRENT_KEY, id)
  } catch {
    return
  }
}

const blobToBase64 = async (blob: Blob): Promise<string> => {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

const base64ToBlob = (data: string, type: string): Blob => {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return new Blob([bytes], { type })
}

const serialize = async (session: ChatSession): Promise<SerializedSession> => ({
  ...session,
  files: await Promise.all(
    session.files.map(async (file) => ({
      name: file.name,
      text: file.text,
      source: file.source
        ? { type: file.source.type || 'application/pdf', data: await blobToBase64(file.source) }
        : undefined,
    })),
  ),
})

const downloadBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const toMarkdown = (session: ChatSession) => {
  const lines = [
    `# ${session.title}`,
    '',
    `- Modello: ${session.model || '—'}`,
    `- Aggiornata: ${new Date(session.updatedAt).toLocaleString('it-IT')}`,
    `- Tag: ${session.tags.length ? session.tags.join(', ') : '—'}`,
    '',
  ]
  for (const message of session.messages) {
    lines.push(`## ${message.role === 'user' ? 'Utente' : 'L.U.N.A.'}`)
    lines.push('')
    lines.push(message.content)
    lines.push('')
  }
  return lines.join('\n')
}

export async function exportSession(session: ChatSession, format: 'json' | 'md' = 'json'): Promise<void> {
  if (format === 'md') {
    const blob = new Blob([toMarkdown(session)], { type: 'text/markdown;charset=utf-8' })
    downloadBlob(blob, `luna-sessione-${new Date(session.updatedAt).toISOString().slice(0, 10)}.md`)
    return
  }
  const serialized = await serialize(session)
  const blob = new Blob([JSON.stringify(serialized, null, 2)], { type: 'application/json;charset=utf-8' })
  downloadBlob(blob, `luna-sessione-${new Date(session.updatedAt).toISOString().slice(0, 10)}.json`)
}

export async function exportSessions(sessions: ChatSession[]): Promise<void> {
  const serialized = await Promise.all(sessions.map(serialize))
  const blob = new Blob([JSON.stringify({ version: 1, exportedAt: Date.now(), sessions: serialized }, null, 2)], {
    type: 'application/json;charset=utf-8',
  })
  downloadBlob(blob, `luna-sessioni-${new Date().toISOString().slice(0, 10)}.json`)
}

const parseSession = (parsed: Partial<SerializedSession>): ChatSession => {
  if (!Array.isArray(parsed.messages)) throw new Error('File sessione non valido.')
  const files: ContextFile[] = Array.isArray(parsed.files)
    ? parsed.files.map((item) => ({
        name: typeof item.name === 'string' ? item.name : 'documento',
        text: typeof item.text === 'string' ? item.text : '',
        source:
          item.source && typeof item.source.data === 'string'
            ? base64ToBlob(item.source.data, item.source.type || 'application/pdf')
            : undefined,
      }))
    : []
  const now = Date.now()
  return normalizeSession({
    id: globalThis.crypto?.randomUUID?.() ?? `${now}-${Math.random().toString(16).slice(2)}`,
    title:
      typeof parsed.title === 'string' && parsed.title
        ? parsed.title
        : sessionTitle(parsed.messages as ChatMessage[]),
    createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : now,
    updatedAt: now,
    model: typeof parsed.model === 'string' ? parsed.model : '',
    messages: parsed.messages as ChatMessage[],
    files,
    images: Array.isArray(parsed.images) ? (parsed.images as ContextImage[]) : [],
    summary: typeof parsed.summary === 'string' ? parsed.summary : '',
    facts: Array.isArray(parsed.facts) ? parsed.facts.filter((fact): fact is string => typeof fact === 'string') : [],
    tags: Array.isArray(parsed.tags) ? (parsed.tags as string[]) : [],
  })
}

export async function importSession(file: File): Promise<ChatSession> {
  const parsed = JSON.parse(await file.text()) as Partial<SerializedSession>
  return parseSession(parsed)
}

export async function importSessions(file: File): Promise<ChatSession[]> {
  const parsed = JSON.parse(await file.text()) as unknown
  if (Array.isArray(parsed)) return parsed.map((item) => parseSession(item as Partial<SerializedSession>))
  if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { sessions?: unknown[] }).sessions)) {
    return (parsed as { sessions: unknown[] }).sessions.map((item) => parseSession(item as Partial<SerializedSession>))
  }
  return [parseSession(parsed as Partial<SerializedSession>)]
}
