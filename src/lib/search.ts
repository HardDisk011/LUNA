import type { Note } from './notes'
import type { ChatSession } from './sessions'

export type SearchType = 'message' | 'note' | 'file' | 'summary'

export interface SearchHit {
  id: string
  type: SearchType
  title: string
  snippet: string
  score: number
  sessionId?: string
  noteId?: string
  file?: string
  page?: number
  messageId?: string
}

const STOP = new Set([
  'the', 'and', 'for', 'con', 'che', 'cosa', 'come', 'dove', 'per', 'del', 'della', 'dei', 'gli',
  'una', 'uno', 'sono', 'questo', 'questa', 'tra', 'fra', 'non',
])

const fold = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

const tokenize = (value: string) =>
  fold(value)
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1 && !STOP.has(word))

const countMatches = (haystack: string, tokens: string[]) => {
  if (!haystack) return 0
  const lower = fold(haystack)
  let score = 0
  for (const token of tokens) {
    let index = lower.indexOf(token)
    while (index >= 0) {
      score += 1
      index = lower.indexOf(token, index + token.length)
    }
  }
  return score
}

const snippetAround = (haystack: string, tokens: string[], radius = 90): string => {
  const lower = fold(haystack)
  const positions = tokens
    .map((token) => lower.indexOf(token))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)
  const start = Math.max(0, (positions[0] ?? 0) - radius)
  const end = Math.min(lower.length, (positions[0] ?? 0) + radius)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < lower.length ? '…' : ''
  return `${prefix}${lower.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`
}

export interface SearchInput {
  sessions: ChatSession[]
  notes: Note[]
  files?: { name: string; text: string }[]
}

export function searchAll(query: string, input: SearchInput, limit = 30): SearchHit[] {
  const tokens = tokenize(query.trim())
  if (!tokens.length) return []
  const needle = tokens.join(' ')
  const hits: SearchHit[] = []

  for (const session of input.sessions) {
    for (const message of session.messages) {
      const score = countMatches(message.content, tokens) + (fold(message.content).includes(needle) ? 3 : 0)
      if (score <= 0) continue
      const page = message.content.match(/\[pag\.\s*(\d+)\]/i)
      hits.push({
        id: `msg-${message.id}`,
        type: 'message',
        title: session.title,
        snippet: snippetAround(message.content, tokens),
        score: score + (message.role === 'user' ? 1 : 0),
        sessionId: session.id,
        messageId: message.id,
        page: page ? Number(page[1]) : undefined,
      })
    }
    if (session.summary && countMatches(session.summary, tokens) > 0) {
      hits.push({
        id: `sum-${session.id}`,
        type: 'summary',
        title: session.title,
        snippet: snippetAround(session.summary, tokens),
        score: countMatches(session.summary, tokens),
        sessionId: session.id,
      })
    }
    for (const file of session.files) {
      const score = countMatches(file.text, tokens) + (fold(file.name).includes(needle) ? 2 : 0)
      if (score <= 0) continue
      hits.push({
        id: `file-${session.id}-${file.name}`,
        type: 'file',
        title: file.name,
        snippet: snippetAround(file.text, tokens),
        score,
        sessionId: session.id,
        file: file.name,
      })
    }
  }

  for (const file of input.files ?? []) {
    const score = countMatches(file.text, tokens) + (fold(file.name).includes(needle) ? 2 : 0)
    if (score <= 0) continue
    hits.push({
      id: `live-${file.name}`,
      type: 'file',
      title: file.name,
      snippet: snippetAround(file.text, tokens),
      score,
      file: file.name,
    })
  }

  for (const note of input.notes) {
    const haystack = `${note.title}\n${note.body}\n${note.tags.join(' ')}`
    const score = countMatches(haystack, tokens)
    if (score <= 0) continue
    hits.push({
      id: `note-${note.id}`,
      type: 'note',
      title: note.title,
      snippet: snippetAround(`${note.title}. ${note.body}`, tokens),
      score: score + 1,
      noteId: note.id,
      sessionId: note.sessionId,
      file: note.file,
      page: note.page,
    })
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}
