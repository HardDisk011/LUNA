import { useCallback, useMemo, useState } from 'react'
import { Brain, Check, Download, Play, RotateCcw, Sparkles, Trash2 } from 'lucide-react'

import { useI18n } from '../lib/i18n'
import {
  cardsToAnki,
  cardsToCsv,
  downloadText,
  dueCards,
  gradeCard,
  stats,
  type Grade,
  type SRSCard,
} from '../lib/srs'
import { Modal } from './Modal'

interface ReviewProps {
  cards: SRSCard[]
  onChange: (cards: SRSCard[]) => void
  onClose: () => void
}

export function Review({ cards, onChange, onClose }: ReviewProps) {
  const { t } = useI18n()
  const [queue, setQueue] = useState<string[] | null>(null)
  const [position, setPosition] = useState(0)
  const [flipped, setFlipped] = useState(false)

  const summary = useMemo(() => stats(cards), [cards])
  const due = useMemo(() => dueCards(cards), [cards])
  const activeId = queue?.[position]
  const active = cards.find((card) => card.id === activeId)
  const reviewing = queue !== null

  const start = useCallback(() => {
    setQueue(dueCards(cards).map((card) => card.id))
    setPosition(0)
    setFlipped(false)
  }, [cards])

  const grade = (value: Grade) => {
    if (!active) return
    onChange(gradeCard(cards, active.id, value))
    setFlipped(false)
    if (queue && position + 1 >= queue.length) {
      setPosition(position + 1)
    } else {
      setPosition((current) => current + 1)
    }
  }

  const finished = reviewing && (!active || position >= (queue?.length ?? 0))

  return (
    <Modal title={t('review.title')} subtitle={t('review.subtitle')} onClose={onClose} wide>
      <div className="review-stats">
        <div className="review-stat">
          <span>{t('review.due')}</span>
          <strong>{summary.due}</strong>
        </div>
        <div className="review-stat">
          <span>{t('review.total')}</span>
          <strong>{summary.total}</strong>
        </div>
        <div className="review-stat">
          <span>{t('review.new')}</span>
          <strong>{summary.newCards}</strong>
        </div>
        <div className="review-stat">
          <span>{t('review.learning')}</span>
          <strong>{summary.learning}</strong>
        </div>
        <div className="review-stat">
          <span>{t('review.mature')}</span>
          <strong>{summary.mature}</strong>
        </div>
      </div>

      {!reviewing && (
        <div className="review-start">
          <p className="settings-hint">
            {due.length
              ? `${due.length} ${t('review.cardOf').toLowerCase()} · SM-2`
              : t('review.empty')}
          </p>
          <div className="review-toolbar">
            <button type="button" className="primary-button" disabled={!due.length} onClick={start}>
              <Play size={14} /> {t('review.start')}
            </button>
            <button
              type="button"
              className="ghost-button"
              disabled={!cards.length}
              onClick={() => downloadText(cardsToAnki(cards), 'luna-anki.txt', 'text/plain')}
            >
              <Download size={14} /> {t('review.exportAnki')}
            </button>
            <button
              type="button"
              className="ghost-button"
              disabled={!cards.length}
              onClick={() => downloadText(cardsToCsv(cards), 'luna-cards.csv', 'text/csv')}
            >
              <Download size={14} /> {t('review.exportCsv')}
            </button>
            <button
              type="button"
              className="ghost-button danger-text"
              disabled={!cards.length}
              onClick={() => {
                if (window.confirm(t('review.reset') + '?')) onChange([])
              }}
            >
              <Trash2 size={14} /> {t('review.reset')}
            </button>
          </div>

          {summary.decks.length > 0 && (
            <div className="review-decks">
              {summary.decks.map((deck) => (
                <div key={deck.deck} className="review-deck">
                  <strong>{deck.deck}</strong>
                  <span>
                    {deck.due}/{deck.total}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {reviewing && !finished && active && (
        <div className="review-session">
          <div className="review-progress">
            <Brain size={14} /> {position + 1} / {queue?.length ?? 0} · {active.deck}
            {active.interval > 0 && <span className="muted"> · {active.interval}g</span>}
          </div>
          <button
            type="button"
            className={`review-card${flipped ? ' review-card--flipped' : ''}`}
            onClick={() => setFlipped((value) => !value)}
          >
            <span className="section-label">{flipped ? 'RISPOSTA' : 'DOMANDA'}</span>
            <p>{flipped ? active.back : active.front}</p>
            {!flipped && <small>{t('review.showAnswer')}</small>}
          </button>
          {flipped && (
            <div className="review-grades">
              <button type="button" className="grade grade--again" onClick={() => grade('again')}>
                {t('review.again')}
              </button>
              <button type="button" className="grade grade--hard" onClick={() => grade('hard')}>
                {t('review.hard')}
              </button>
              <button type="button" className="grade grade--good" onClick={() => grade('good')}>
                {t('review.good')}
              </button>
              <button type="button" className="grade grade--easy" onClick={() => grade('easy')}>
                {t('review.facile')}
              </button>
            </div>
          )}
        </div>
      )}

      {finished && (
        <div className="quiz-result">
          <Sparkles size={28} />
          <h3>{t('review.done')}</h3>
          <p>
            {summary.due} {t('review.due').toLowerCase()} · {summary.total} {t('review.total').toLowerCase()}
          </p>
          <div className="review-toolbar">
            <button
              type="button"
              className="ghost-button"
              onClick={() => {
                setQueue(null)
                setPosition(0)
              }}
            >
              <Check size={14} /> {t('common.close')}
            </button>
            <button type="button" className="ghost-button" onClick={start} disabled={!dueCards(cards).length}>
              <RotateCcw size={14} /> {t('review.start')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
