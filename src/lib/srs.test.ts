import { describe, expect, it } from 'vitest'

import { addCards, cardsToAnki, cardsToCsv, dueCards, gradeCard, schedule, stats, type SRSCard } from './srs'

const NOW = 1_700_000_000_000

const base = (overrides: Partial<SRSCard> = {}): SRSCard => ({
  id: 'card-1',
  front: 'Domanda',
  back: 'Risposta',
  deck: 'Test',
  ease: 2.5,
  interval: 0,
  due: NOW,
  reps: 0,
  lapses: 0,
  lastReviewed: null,
  createdAt: NOW,
  ...overrides,
})

describe('SM-2 scheduling', () => {
  it('schedules a new card one day out with good', () => {
    const next = schedule(base(), 'good', NOW)
    expect(next.interval).toBe(1)
    expect(next.reps).toBe(1)
    expect(next.due).toBe(NOW + 86_400_000)
  })

  it('relearns after an again grade', () => {
    const next = schedule(base({ interval: 10, reps: 4 }), 'again', NOW)
    expect(next.interval).toBe(0)
    expect(next.reps).toBe(1)
    expect(next.lapses).toBe(1)
    expect(next.due - NOW).toBe(60_000)
  })

  it('grows intervals on easy', () => {
    const next = schedule(base({ interval: 10, reps: 4 }), 'easy', NOW)
    expect(next.interval).toBeGreaterThan(10)
    expect(next.ease).toBeGreaterThan(2.5)
  })

  it('grades only the target card', () => {
    const cards = [base({ id: 'a' }), base({ id: 'b' })]
    const updated = gradeCard(cards, 'a', 'good', NOW)
    expect(updated[0].reps).toBe(1)
    expect(updated[1].reps).toBe(0)
  })
})

describe('deck helpers', () => {
  it('adds cards and skips duplicates', () => {
    const first = addCards([], [{ front: 'Q', back: 'A' }], 'Deck')
    expect(first.added).toBe(1)
    const second = addCards(first.cards, [{ front: 'Q', back: 'A' }], 'Deck')
    expect(second.added).toBe(0)
    expect(second.cards).toHaveLength(1)
  })

  it('returns only due cards', () => {
    const cards = [base({ id: 'a', due: NOW - 1 }), base({ id: 'b', due: NOW + 1000 })]
    expect(dueCards(cards, NOW).map((card) => card.id)).toEqual(['a'])
  })

  it('summarizes stats', () => {
    const cards = [base({ id: 'a' }), base({ id: 'b', reps: 2, interval: 30 })]
    const summary = stats(cards, NOW)
    expect(summary.total).toBe(2)
    expect(summary.due).toBe(2)
    expect(summary.newCards).toBe(1)
    expect(summary.mature).toBe(1)
  })
})

describe('exports', () => {
  it('writes Anki and CSV headers', () => {
    const cards = [base()]
    expect(cardsToAnki(cards)).toContain('#separator:tab')
    expect(cardsToCsv(cards)).toContain('"Fronte"')
  })
})
