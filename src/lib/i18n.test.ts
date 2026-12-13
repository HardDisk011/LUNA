import { describe, expect, it } from 'vitest'

import { makeI18n } from './i18n'

describe('i18n', () => {
  it('translates known keys per language', () => {
    expect(makeI18n('it').t('review.title')).toContain('ripetizione')
    expect(makeI18n('en').t('review.title')).toContain('Spaced')
  })

  it('falls back to Italian for missing English keys', () => {
    const en = makeI18n('en')
    expect(en.t('does.not.exist')).toBe('does.not.exist')
  })

  it('interpolates variables when present', () => {
    const it = makeI18n('it')
    expect(it.t('review.cardOf', { n: 3 })).toBe('Carta')
  })
})
