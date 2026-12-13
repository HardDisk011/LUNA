import { describe, expect, it } from 'vitest'

import type { Note } from './notes'
import { searchAll } from './search'
import type { ChatSession } from './sessions'

const session: ChatSession = {
  id: 's1',
  title: 'Fisica',
  createdAt: 1,
  updatedAt: 1,
  model: 'llama',
  messages: [
    { id: 'm1', role: 'user', content: 'Spiega la gravità e la caduta dei corpi', time: '10:00' },
    { id: 'm2', role: 'assistant', content: 'La gravità attira i corpi [pag. 4]', time: '10:01', sources: [] },
  ],
  files: [{ name: 'appunti.pdf', text: 'La forza di gravità è una interazione fondamentale.' }],
  images: [],
  summary: 'Riassunto sulla gravità',
  facts: [],
  tags: ['fisica'],
}

const notes: Note[] = [
  {
    id: 'n1',
    title: 'Gravità',
    body: 'Newton e la mela',
    tags: ['fisica', 'storia'],
    createdAt: 1,
    updatedAt: 1,
  },
]

describe('searchAll', () => {
  it('finds messages, files, summaries and notes', () => {
    const hits = searchAll('gravità', { sessions: [session], notes })
    const types = new Set(hits.map((hit) => hit.type))
    expect(types.has('message')).toBe(true)
    expect(types.has('file')).toBe(true)
    expect(types.has('summary')).toBe(true)
    expect(types.has('note')).toBe(true)
  })

  it('filters stop words and short input', () => {
    expect(searchAll('   ', { sessions: [session], notes })).toEqual([])
    expect(searchAll('a', { sessions: [session], notes })).toEqual([])
  })

  it('returns session links for jump targets', () => {
    const [hit] = searchAll('gravità', { sessions: [session], notes })
    expect(hit.sessionId === 's1' || hit.noteId === 'n1').toBe(true)
  })
})
