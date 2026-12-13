export interface Note {
  id: string
  title: string
  body: string
  tags: string[]
  sessionId?: string
  file?: string
  page?: number
  createdAt: number
  updatedAt: number
}

const KEY = 'luna-notes-v1'

const normalize = (value: unknown): Note | null => {
  if (!value || typeof value !== 'object') return null
  const item = value as Partial<Note>
  if (typeof item.id !== 'string') return null
  const now = Date.now()
  return {
    id: item.id,
    title: typeof item.title === 'string' && item.title.trim() ? item.title : 'Senza titolo',
    body: typeof item.body === 'string' ? item.body : '',
    tags: Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 20) : [],
    sessionId: typeof item.sessionId === 'string' ? item.sessionId : undefined,
    file: typeof item.file === 'string' ? item.file : undefined,
    page: typeof item.page === 'number' ? item.page : undefined,
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : now,
    updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : now,
  }
}

export function loadNotes(): Note[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed)
      ? parsed.map(normalize).filter((item): item is Note => Boolean(item)).sort((a, b) => b.updatedAt - a.updatedAt)
      : []
  } catch {
    return []
  }
}

export function saveNotes(notes: Note[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(notes.slice(0, 1000)))
  } catch {
    return
  }
}

export function createNote(partial: Partial<Note> = {}): Note {
  const now = Date.now()
  return {
    id: globalThis.crypto?.randomUUID?.() ?? `${now}-${Math.random().toString(16).slice(2)}`,
    title: partial.title?.trim() || 'Nuova nota',
    body: partial.body ?? '',
    tags: partial.tags ?? [],
    sessionId: partial.sessionId,
    file: partial.file,
    page: partial.page,
    createdAt: now,
    updatedAt: now,
  }
}

export function upsertNote(notes: Note[], note: Note): Note[] {
  const next = { ...note, updatedAt: Date.now() }
  return [next, ...notes.filter((item) => item.id !== note.id)]
}
