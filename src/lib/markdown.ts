import type { Artifact } from './types'

export function parseArtifacts(text: string): Artifact[] {
  const artifacts: Artifact[] = []

  for (const match of text.matchAll(/```(\w+)?\n([\s\S]*?)```/g)) {
    const language = (match[1] ?? '').toLowerCase()
    const content = match[2].trim()
    if (!content) continue
    if (language === 'mermaid') {
      artifacts.push({ kind: 'mermaid', content })
    } else if (language === 'json' && content.trimStart().startsWith('{')) {
      artifacts.push({ kind: 'code', language: 'json', content })
    } else {
      artifacts.push({ kind: 'code', language: language || 'testo', content })
    }
  }

  const lines = text.split('\n')
  let table: string[] = []
  const flush = () => {
    if (table.length >= 2) artifacts.push({ kind: 'table', content: table.join('\n') })
    table = []
  }

  for (const line of lines) {
    if (line.trim().startsWith('|') && line.trim().endsWith('|')) table.push(line)
    else flush()
  }
  flush()

  return artifacts.slice(0, 8)
}

const cleanJson = (text: string) => {
  const trimmed = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim()
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  return start >= 0 && end > start ? trimmed.slice(start, end + 1) : trimmed
}

interface RawCard {
  domanda?: unknown
  risposta?: unknown
}

export function parseFlashcards(text: string) {
  try {
    const parsed = JSON.parse(cleanJson(text)) as { cards?: RawCard[] }
    const cards = (parsed.cards ?? [])
      .filter(
        (card): card is { domanda: string; risposta: string } =>
          typeof card.domanda === 'string' && typeof card.risposta === 'string',
      )
      .slice(0, 24)
    if (cards.length) return cards
  } catch {
    return fallbackFlashcards(text)
  }
  return fallbackFlashcards(text)
}

function fallbackFlashcards(text: string) {
  const parts = text.split(/(?=Domanda\s*\d*\s*:)/i)
  const blocks = parts.filter((part) => /^\s*Domanda/i.test(part))
  return blocks
    .map((block) => {
      const question = block.match(/Domanda\s*\d*\s*:\s*([\s\S]*?)(?=Risposta\s*:)/i)?.[1]
      const answer = block.match(/Risposta\s*:\s*([\s\S]*)/i)?.[1]
      if (!question || !answer) return null
      return {
        domanda: question.trim().replace(/\n+/g, ' '),
        risposta: answer.trim().replace(/\n+/g, ' '),
      }
    })
    .filter((card): card is { domanda: string; risposta: string } => Boolean(card))
    .slice(0, 24)
}

interface RawQuestion {
  domanda?: unknown
  opzioni?: unknown
  corretta?: unknown
  spiegazione?: unknown
}

export interface QuizQuestion {
  domanda: string
  opzioni: string[]
  corretta: number
  spiegazione?: string
}

export function parseQuiz(text: string): QuizQuestion[] {
  try {
    const parsed = JSON.parse(cleanJson(text)) as { questions?: RawQuestion[] }
    const questions = (parsed.questions ?? [])
      .filter(
        (question): question is QuizQuestion =>
          typeof question.domanda === 'string' &&
          Array.isArray(question.opzioni) &&
          question.opzioni.length >= 2 &&
          question.opzioni.every((option) => typeof option === 'string') &&
          typeof question.corretta === 'number' &&
          Number.isInteger(question.corretta) &&
          question.corretta >= 0 &&
          question.corretta < question.opzioni.length,
      )
      .slice(0, 24)
    if (questions.length) return questions
  } catch {
    return []
  }
  return []
}

interface RawOpenQuestion {
  domanda?: unknown
  criteri?: unknown
}

export interface OpenQuestion {
  domanda: string
  criteri: string
}

export function parseOpenQuestions(text: string): OpenQuestion[] {
  try {
    const parsed = JSON.parse(cleanJson(text)) as { questions?: RawOpenQuestion[] }
    const questions = (parsed.questions ?? [])
      .filter((question): question is RawOpenQuestion & { domanda: string } => typeof question.domanda === 'string')
      .map((question) => ({
        domanda: question.domanda.trim(),
        criteri: typeof question.criteri === 'string' ? question.criteri.trim() : '',
      }))
      .filter((question) => Boolean(question.domanda))
      .slice(0, 24)
    if (questions.length) return questions
  } catch {
    return []
  }
  return []
}

export interface OpenEvaluation {
  punteggio: number
  giudizio: string
  miglioramento: string
}

export function parseEvaluation(text: string): OpenEvaluation | null {
  try {
    const parsed = JSON.parse(cleanJson(text)) as {
      punteggio?: unknown
      giudizio?: unknown
      miglioramento?: unknown
    }
    const score =
      typeof parsed.punteggio === 'number'
        ? parsed.punteggio
        : typeof parsed.punteggio === 'string'
          ? Number(parsed.punteggio.replace(',', '.'))
          : Number.NaN
    if (!Number.isFinite(score)) return null
    return {
      punteggio: Math.max(0, Math.min(10, Math.round(score))),
      giudizio: typeof parsed.giudizio === 'string' ? parsed.giudizio : '',
      miglioramento: typeof parsed.miglioramento === 'string' ? parsed.miglioramento : '',
    }
  } catch {
    const score = text.match(/(\d{1,2}(?:[.,]\d)?)\s*\/\s*10/)
    if (!score) return null
    return {
      punteggio: Math.max(0, Math.min(10, Math.round(Number(score[1].replace(',', '.'))))),
      giudizio: text.trim().slice(0, 600),
      miglioramento: '',
    }
  }
}
