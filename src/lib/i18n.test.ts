import { describe, expect, it } from 'vitest'

import { LANG_LABELS, makeI18n } from './i18n'

describe('i18n', () => {
  it('translates known keys per language', () => {
    expect(makeI18n('it').t('review.title')).toContain('ripetizione')
    expect(makeI18n('en').t('review.title')).toContain('Spaced')
    expect(makeI18n('es').t('review.title')).toContain('espaciado')
    expect(makeI18n('fr').t('review.title')).toContain('espacée')
    expect(makeI18n('de').t('review.title')).toContain('Wiederholung')
    expect(makeI18n('pt').t('review.title')).toContain('espaçada')
  })

  it('exposes language labels for all supported languages', () => {
    expect(Object.keys(LANG_LABELS).sort()).toEqual(['de', 'en', 'es', 'fr', 'it', 'pt'])
  })

  it('falls back for unknown keys', () => {
    const en = makeI18n('en')
    expect(en.t('does.not.exist')).toBe('does.not.exist')
  })

  it('translates self-hosted strings in every supported language', () => {
    for (const lang of Object.keys(LANG_LABELS) as Array<keyof typeof LANG_LABELS>) {
      const t = makeI18n(lang).t
      for (const key of [
        'app.subtitleSelfhosted',
        'intro.selfhosted',
        'chat.selfhostedOffline',
        'settings.selfhostedHost',
        'settings.selfhostedToken',
        'settings.selfhostedConnected',
      ]) {
        expect(t(key), `${lang}:${key}`).not.toBe(key)
      }
      expect(t('settings.selfhostedConnected', { models: 'qwen2.5:3b' })).toContain('qwen2.5:3b')
    }
  })
})
