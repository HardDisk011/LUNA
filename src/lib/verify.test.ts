import { describe, expect, it } from 'vitest'

import { citedPages, parseCritique, verifyCitations } from './verify'

describe('citation verification', () => {
  it('extracts unique page references in order', () => {
    expect(citedPages('Vedi [pag. 3] e [pag. 1], poi [pag. 3].')).toEqual([1, 3])
  })

  it('flags citations missing from sources', () => {
    const check = verifyCitations('Come detto [pag. 2] e [pag. 9].', [
      { label: 'doc', text: 'due', page: 2 },
      { label: 'doc', text: 'quattro', page: 4 },
    ])
    expect(check.total).toBe(2)
    expect(check.valid).toBe(1)
    expect(check.missing).toEqual([9])
  })

  it('accepts all citations when sources have no pages', () => {
    const check = verifyCitations('[pag. 1]', [{ label: 'doc', text: 'senza pagina' }])
    expect(check.total).toBe(1)
    expect(check.valid).toBe(1)
    expect(check.missing).toEqual([])
  })
})

describe('critique parsing', () => {
  it('parses fenced JSON reports', () => {
    const report = parseCritique(
      '```json\n{"verdetto":"errato","problemi":["contraddizione"],"correzioni":["correggi"],"sintesi":"no"}\n```',
    )
    expect(report).toEqual({
      verdetto: 'errato',
      problemi: ['contraddizione'],
      correzioni: ['correggi'],
      sintesi: 'no',
    })
  })

  it('returns null for unreadable output', () => {
    expect(parseCritique('non è json')).toBeNull()
  })
})
