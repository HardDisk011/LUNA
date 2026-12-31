import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, ChevronLeft, ChevronRight, RotateCcw, Sparkles } from 'lucide-react'

import { completeAI } from '../lib/ai'
import { useI18n } from '../lib/i18n'
import { parseFlashcards } from '../lib/markdown'
import { STUDY_SYSTEM } from '../lib/persona'
import type { ChatSettings } from '../lib/settings'
import type { ContextFile } from '../lib/types'
import { Modal } from './Modal'

interface StudyProps {
  files: ContextFile[]
  model: string
  settings: ChatSettings
  onAddToReview: (cards: { domanda: string; risposta: string }[]) => void
  onClose: () => void
}

interface Card {
  domanda: string
  risposta: string
}

export function Study({ files, model, settings, onAddToReview, onClose }: StudyProps) {
  const { t } = useI18n()
  const [cards, setCards] = useState<Card[]>([])
  const [count, setCount] = useState(6)
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const generateRef = useRef<() => Promise<void>>(async () => {})

  const generate = useCallback(async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError(null)
    setCards([])
    setIndex(0)
    setFlipped(false)
    setAdded(false)

    const source = files
      .map((file) => `--- ${file.name} ---\n${file.text}`)
      .join('\n\n')
      .slice(0, 16000)

    try {
      const response = await completeAI(settings, {
        model,
        system: STUDY_SYSTEM,
        messages: [
          {
            role: 'user',
            content: `Crea esattamente ${count} flashcard da questo documento:\n\n${source}`,
          },
        ],
        format: 'json',
        options: {
          temperature: 0.35,
          num_ctx: settings.numCtx,
          keep_alive: settings.keepAlive,
        },
        signal: controller.signal,
      })
      const parsed = parseFlashcards(response.content)
      if (!parsed.length) throw new Error(t('study.noCards'))
      setCards(parsed)
    } catch (caught) {
      if (abortRef.current !== controller) return
      const failure = caught as Error
      if (failure.name !== 'AbortError') setError(failure.message || t('study.generationFailed'))
    } finally {
      if (abortRef.current !== controller) return
      setLoading(false)
      abortRef.current = null
    }
  }, [count, files, model, settings, t])

  useEffect(() => {
    generateRef.current = generate
  }, [generate])

  useEffect(() => {
    void generateRef.current()
    return () => abortRef.current?.abort()
  }, [])

  const card = cards[index]

  return (
    <Modal
      title={t('study.title')}
      subtitle={t('study.subtitle')}
      onClose={onClose}
      wide
    >
      <div className="generator-controls">
        <label>
          {t('study.flashcards')}
          <select value={count} onChange={(event) => setCount(Number(event.target.value))}>
            {[4, 6, 8, 10, 12, 16, 20].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="ghost-button" disabled={loading} onClick={() => void generate()}>
          <RotateCcw size={14} /> {t('common.regenerate')}
        </button>
        <button
          type="button"
          className="ghost-button"
          disabled={!cards.length || added}
          onClick={() => {
            onAddToReview(cards)
            setAdded(true)
          }}
        >
          <BookOpen size={14} /> {added ? t('study.addedToReview') : t('study.addToReview')}
        </button>
      </div>

      {loading && (
        <div className="study-loading">
          <Sparkles size={24} className="spin" />
          <p>{t('study.preparing')}</p>
        </div>
      )}

      {error && (
        <div className="study-error">
          <p>{error}</p>
          <button type="button" className="primary-button" onClick={() => void generate()}>
            <RotateCcw size={14} /> {t('study.retry')}
          </button>
        </div>
      )}

      {!loading && !error && card && (
        <div className="study-wrap">
          <div className="study-progress">
            {cards.map((_, position) => (
              <button
                key={position}
                type="button"
                className={`study-dot${position === index ? ' study-dot--active' : ''}${position < index ? ' study-dot--done' : ''}`}
                aria-label={t('study.cardAria', { n: position + 1 })}
              />
            ))}
          </div>

          <button
            type="button"
            className={`study-card${flipped ? ' study-card--flipped' : ''}`}
            onClick={() => setFlipped((current) => !current)}
          >
            <span className="section-label">// {flipped ? t('study.answer') : t('study.question')}</span>
            <p>{flipped ? card.risposta : card.domanda}</p>
            <small>{flipped ? t('study.clickQuestion') : t('study.clickAnswer')}</small>
          </button>

          <div className="study-navigation">
            <button
              type="button"
              className="ghost-button"
              disabled={index === 0}
              onClick={() => {
                setIndex((current) => current - 1)
                setFlipped(false)
              }}
            >
              <ChevronLeft size={14} /> {t('common.back')}
            </button>
            <span className="muted">{index + 1} / {cards.length}</span>
            <button
              type="button"
              className="primary-button"
              disabled={index === cards.length - 1}
              onClick={() => {
                setIndex((current) => current + 1)
                setFlipped(false)
              }}
            >
              {t('common.next')} <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
