import { describe, expect, it } from 'vitest'
import { trimHistory } from './context'
import type { ChatMessage } from './types'

const msg = (content: string, role: 'user' | 'assistant' = 'user'): ChatMessage => ({
  id: content,
  role,
  content,
  time: '00:00',
})

describe('trimHistory', () => {
  it('keeps most recent messages within budget', () => {
    const history = [msg('a'.repeat(4000)), msg('b'.repeat(4000)), msg('c'.repeat(40))]
    const result = trimHistory(history, 200, 0)
    expect(result.history.map((m) => m.id)).toEqual(['c'.repeat(40)])
    expect(result.removed).toBe(2)
  })
})
