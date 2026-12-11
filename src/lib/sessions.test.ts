import { describe, expect, it } from 'vitest'
import { sessionTitle } from './sessions'

describe('sessions', () => {
  it('builds title from first user message', () => {
    expect(sessionTitle([{ id:'1', role:'user', content:'Ciao come va', time:'0' } as any])).toBe('Ciao come va')
    expect(sessionTitle([])).toBe('Nuova chat')
  })
})
