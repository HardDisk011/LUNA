export type Grade = 'again' | 'hard' | 'good' | 'easy'

export interface SRSCard {
  id: string
  front: string
  back: string
  deck: string
  sessionId?: string
  ease: number
  interval: number
  due: number
  reps: number
  lapses: number
  lastReviewed: number | null
  createdAt: number
}

const KEY = 'luna-srs-cards-v1'
const DAY = 86_400_000

const normalize = (value: unknown): SRSCard | null => {
  if (!value || typeof value !== 'object') return null
  const item = value as Partial<SRSCard>
  if (typeof item.id !== 'string' || typeof item.front !== 'string' || typeof item.back !== 'string') return null
  return {
    id: item.id,
    front: item.front,
    back: item.back,
    deck: typeof item.deck === 'string' && item.deck ? item.deck : 'Ripasso',
    sessionId: typeof item.sessionId === 'string' ? item.sessionId : undefined,
    ease: typeof item.ease === 'number' && item.ease >= 1.3 ? item.ease : 2.5,
    interval: typeof item.interval === 'number' && item.interval >= 0 ? item.interval : 0,
    due: typeof item.due === 'number' ? item.due : Date.now(),
    reps: typeof item.reps === 'number' ? item.reps : 0,
    lapses: typeof item.lapses === 'number' ? item.lapses : 0,
    lastReviewed: typeof item.lastReviewed === 'number' ? item.lastReviewed : null,
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
  }
}

export function loadCards(): SRSCard[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed)
      ? parsed.map(normalize).filter((item): item is SRSCard => Boolean(item))
      : []
  } catch {
    return []
  }
}

export function saveCards(cards: SRSCard[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(cards.slice(0, 5000)))
  } catch {
    return
  }
}

export function schedule(card: SRSCard, grade: Grade, now = Date.now()): SRSCard {
  const next: SRSCard = { ...card, lastReviewed: now, reps: card.reps + 1 }
  switch (grade) {
    case 'again':
      next.ease = Math.max(1.3, card.ease - 0.2)
      next.interval = 0
      next.lapses = card.lapses + 1
      next.reps = 1
      next.due = now + 60_000
      break
    case 'hard':
      next.ease = Math.max(1.3, card.ease - 0.15)
      next.interval = card.interval > 0 ? Math.max(1, Math.round(card.interval * 1.2)) : 1
      next.due = now + next.interval * DAY
      break
    case 'good':
      next.ease = card.ease
      next.interval =
        card.reps === 0 ? 1 : card.reps === 1 ? 6 : Math.max(1, Math.round(card.interval * card.ease))
      next.due = now + next.interval * DAY
      break
    case 'easy':
      next.ease = card.ease + 0.15
      next.interval =
        card.interval > 0
          ? Math.max(1, Math.round(card.interval * card.ease * 1.3))
          : card.reps === 0
            ? 4
            : 6
      next.due = now + next.interval * DAY
      break
  }
  return next
}

export function gradeCard(cards: SRSCard[], id: string, grade: Grade, now = Date.now()): SRSCard[] {
  return cards.map((card) => (card.id === id ? schedule(card, grade, now) : card))
}

export function addCards(
  cards: SRSCard[],
  inputs: { front: string; back: string }[],
  deck: string,
  sessionId?: string,
): { cards: SRSCard[]; added: number } {
  const existing = new Set(cards.map((card) => `${card.deck}::${card.front.trim().toLowerCase()}`))
  const now = Date.now()
  const fresh: SRSCard[] = []
  for (const input of inputs) {
    const front = input.front.trim()
    const back = input.back.trim()
    if (!front || !back) continue
    const key = `${deck}::${front.toLowerCase()}`
    if (existing.has(key)) continue
    existing.add(key)
    fresh.push({
      id: globalThis.crypto?.randomUUID?.() ?? `${now}-${Math.random().toString(16).slice(2)}`,
      front,
      back,
      deck,
      sessionId,
      ease: 2.5,
      interval: 0,
      due: now,
      reps: 0,
      lapses: 0,
      lastReviewed: null,
      createdAt: now,
    })
  }
  return { cards: [...fresh, ...cards], added: fresh.length }
}

export function dueCards(cards: SRSCard[], now = Date.now()): SRSCard[] {
  return cards.filter((card) => card.due <= now).sort((a, b) => a.due - b.due)
}

export interface SRSStats {
  total: number
  due: number
  newCards: number
  learning: number
  mature: number
  decks: { deck: string; total: number; due: number }[]
}

export function stats(cards: SRSCard[], now = Date.now()): SRSStats {
  const decks = new Map<string, { total: number; due: number }>()
  for (const card of cards) {
    const entry = decks.get(card.deck) ?? { total: 0, due: 0 }
    entry.total += 1
    if (card.due <= now) entry.due += 1
    decks.set(card.deck, entry)
  }
  return {
    total: cards.length,
    due: cards.filter((card) => card.due <= now).length,
    newCards: cards.filter((card) => card.reps === 0).length,
    learning: cards.filter((card) => card.interval < 21 && card.reps > 0).length,
    mature: cards.filter((card) => card.interval >= 21).length,
    decks: Array.from(decks.entries()).map(([deck, value]) => ({ deck, ...value })),
  }
}

export function removeCard(cards: SRSCard[], id: string): SRSCard[] {
  return cards.filter((card) => card.id !== id)
}

const escapeTsv = (value: string) => value.replace(/\t/g, ' ').replace(/\r?\n/g, '<br>')

export function cardsToAnki(cards: SRSCard[]): string {
  const rows = cards.map((card) => [escapeTsv(card.front), escapeTsv(card.back), escapeTsv(card.deck)].join('\t'))
  return ['#separator:tab', '#html:true', '#columns:Front\tBack\tDeck', ...rows].join('\n')
}

export function cardsToCsv(cards: SRSCard[]): string {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`
  const rows = cards.map((card) => [card.front, card.back, card.deck].map(escape).join(','))
  return [['Fronte', 'Retro', 'Mazzo'].map(escape).join(','), ...rows].join('\n')
}

export function downloadText(content: string, filename: string, mime = 'text/plain'): void {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
