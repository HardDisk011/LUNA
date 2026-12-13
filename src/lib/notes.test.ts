import { describe, expect, it } from 'vitest'

import { createNote, upsertNote } from './notes'

describe('notes', () => {
  it('creates a note with defaults', () => {
    const note = createNote({ sessionId: 's1' })
    expect(note.title).toBe('Nuova nota')
    expect(note.sessionId).toBe('s1')
    expect(note.tags).toEqual([])
  })

  it('upserts without duplicating and moves to the front', () => {
    const first = createNote({ title: 'A' })
    const second = createNote({ title: 'B' })
    const updated = upsertNote([first, second], { ...first, title: 'A2' })
    expect(updated).toHaveLength(2)
    expect(updated[0].title).toBe('A2')
  })
})
