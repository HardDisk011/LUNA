import { describe, expect, it } from 'vitest'
import { chunkText, formatRetrieved, sourceLabel, sourcePage } from './rag'

describe('rag helpers', () => {
  it('chunks long text', () => {
    const chunks = chunkText('ciao mondo '.repeat(200), 120, 20)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks[0].length).toBeLessThanOrEqual(121)
  })

  it('formats retrieved and extracts page', () => {
    const text = formatRetrieved([{ id: 'a', file: 'doc.pdf', text: '[pag. 2] contenuto', score: 1 }])
    expect(text).toContain('doc.pdf')
    expect(sourceLabel('doc.pdf (p. 2)')).toBe('doc.pdf')
    expect(sourcePage('doc.pdf (p. 2)')).toBe(2)
  })
})
