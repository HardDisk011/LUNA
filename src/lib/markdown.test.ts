import { describe, expect, it } from 'vitest'
import { parseEvaluation, parseFlashcards, parseOpenQuestions, parseQuiz } from './markdown'

describe('markdown parsers', () => {
  it('parses quiz json', () => {
    const quiz = parseQuiz(
      JSON.stringify({
        questions: [
          { domanda: 'Cos’è l’acqua?', opzioni: ['H2O', 'CO2'], corretta: 0, spiegazione: 'ok' },
        ],
      }),
    )
    expect(quiz).toHaveLength(1)
    expect(quiz[0].corretta).toBe(0)
  })

  it('parses open questions and evaluation', () => {
    const qs = parseOpenQuestions(JSON.stringify({ questions: [{ domanda: 'Spiega X', criteri: 'chiarezza' }] }))
    expect(qs[0].domanda).toBe('Spiega X')
    const ev = parseEvaluation('{"punteggio":8,"giudizio":"buono","miglioramento":"più esempi"}')
    expect(ev?.punteggio).toBe(8)
  })

  it('falls back for flashcards text', () => {
    const cards = parseFlashcards('Domanda 1: Cos’è?\nRisposta: Una cosa')
    expect(cards[0]).toEqual({ domanda: 'Cos’è?', risposta: 'Una cosa' })
  })
})
