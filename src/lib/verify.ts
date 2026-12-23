import { completeAI } from './ai'
import type { ChatSettings } from './settings'
import type { SourceRef } from './types'

export interface CitationCheck {
  total: number
  valid: number
  missing: number[]
  knownPages: number[]
  note: string
}

const CITE_RE = /\[pag\.\s*(\d+)\]/gi

export function citedPages(content: string): number[] {
  const pages = new Set<number>()
  for (const match of content.matchAll(CITE_RE)) pages.add(Number(match[1]))
  return Array.from(pages).sort((a, b) => a - b)
}

export function verifyCitations(content: string, sources: SourceRef[] | undefined): CitationCheck {
  const cited = citedPages(content)
  const knownPages = Array.from(
    new Set((sources ?? []).map((source) => source.page).filter((page): page is number => typeof page === 'number')),
  ).sort((a, b) => a - b)

  if (!cited.length) {
    return {
      total: 0,
      valid: 0,
      missing: [],
      knownPages,
      note: sources && sources.length ? 'Nessuna citazione esplicita alle pagine.' : 'Nessuna fonte allegata.',
    }
  }

  if (!knownPages.length) {
    return {
      total: cited.length,
      valid: cited.length,
      missing: [],
      knownPages,
      note: 'Citazioni presenti ma fonti senza numero di pagina verificabile.',
    }
  }

  const missing = cited.filter((page) => !knownPages.includes(page))
  return {
    total: cited.length,
    valid: cited.length - missing.length,
    missing,
    knownPages,
    note: missing.length
      ? `Pagine citate non presenti nelle fonti: ${missing.join(', ')}.`
      : 'Tutte le citazioni corrispondono alle fonti recuperate.',
  }
}

export interface VerificationReport {
  verdetto: 'ok' | 'dubbio' | 'errato'
  problemi: string[]
  correzioni: string[]
  sintesi: string
}

const cleanJson = (text: string) => {
  const trimmed = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim()
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  return start >= 0 && end > start ? trimmed.slice(start, end + 1) : trimmed
}

export function parseCritique(text: string): VerificationReport | null {
  try {
    const parsed = JSON.parse(cleanJson(text)) as {
      verdetto?: unknown
      problemi?: unknown
      correzioni?: unknown
      sintesi?: unknown
    }
    const verdetto =
      parsed.verdetto === 'ok' || parsed.verdetto === 'dubbio' || parsed.verdetto === 'errato'
        ? parsed.verdetto
        : 'dubbio'
    return {
      verdetto,
      problemi: Array.isArray(parsed.problemi)
        ? parsed.problemi.filter((item): item is string => typeof item === 'string').slice(0, 8)
        : [],
      correzioni: Array.isArray(parsed.correzioni)
        ? parsed.correzioni.filter((item): item is string => typeof item === 'string').slice(0, 8)
        : [],
      sintesi: typeof parsed.sintesi === 'string' ? parsed.sintesi : '',
    }
  } catch {
    return null
  }
}

export const CRITIQUE_SYSTEM = `Sei L.U.N.A., revisore attento. Verifichi se una risposta è supportata dalle fonti fornite.
Rispondi SOLO con JSON valido:
{"verdetto":"ok|dubbio|errato","problemi":["..."],"correzioni":["..."],"sintesi":"..."}
- "ok": affermazioni coerenti con le fonti.
- "dubbio": parti non verificabili o citazioni incoerenti.
- "errato": contraddizioni chiare con le fonti.
Usa solo italiano, sii conciso.`

export async function critiqueAnswer(input: {
  model: string
  settings: ChatSettings
  answer: string
  sources: SourceRef[]
  signal?: AbortSignal
}): Promise<VerificationReport> {
  const reference = input.sources
    .map((source) => `[${source.file ?? 'fonte'}${source.page ? ` · pag. ${source.page}` : ''}] ${source.text}`)
    .join('\n\n')
    .slice(0, 8000)

  const response = await completeAI(input.settings, {
    model: input.model,
    system: CRITIQUE_SYSTEM,
    messages: [
      {
        role: 'user',
        content: `Fonti:\n${reference || '(nessuna fonte)'}\n\nRisposta da verificare:\n${input.answer.slice(0, 8000)}`,
      },
    ],
    format: 'json',
    options: { temperature: 0.1, num_ctx: input.settings.numCtx, keep_alive: input.settings.keepAlive },
    signal: input.signal,
  })
  const parsed = parseCritique(response.content)
  if (!parsed) throw new Error('Verifica non leggibile. Riprova.')
  return parsed
}
