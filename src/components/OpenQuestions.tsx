import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, RotateCcw, Sparkles, Trophy } from 'lucide-react'

import { parseEvaluation, parseOpenQuestions, type OpenEvaluation, type OpenQuestion } from '../lib/markdown'
import { completeAI } from '../lib/ai'
import { useI18n } from '../lib/i18n'
import { OPEN_EVAL_SYSTEM, OPEN_SYSTEM } from '../lib/persona'
import type { ChatSettings } from '../lib/settings'
import type { ContextFile } from '../lib/types'
import { Modal } from './Modal'

interface OpenQuestionsProps {
  files: ContextFile[]
  model: string
  settings: ChatSettings
  onClose: () => void
}

export function OpenQuestions({ files, model, settings, onClose }: OpenQuestionsProps) {
  const { t } = useI18n()
  const [questions, setQuestions] = useState<OpenQuestion[]>([])
  const [answers, setAnswers] = useState<string[]>([])
  const [evaluations, setEvaluations] = useState<(OpenEvaluation | null)[]>([])
  const [count, setCount] = useState(4)
  const [index, setIndex] = useState(0)
  const [loading, setLoading] = useState(true)
  const [evaluating, setEvaluating] = useState(false)
  const [finished, setFinished] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const generateRef = useRef<() => Promise<void>>(async () => {})

  const generate = useCallback(async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setEvaluating(false)
    setError(null)
    setQuestions([])
    setAnswers([])
    setEvaluations([])
    setIndex(0)
    setFinished(false)

    const source = files
      .map((file) => `--- ${file.name} ---\n${file.text}`)
      .join('\n\n')
      .slice(0, 16000)

    try {
      const response = await completeAI(settings, {
        model,
        system: OPEN_SYSTEM,
        messages: [
          {
            role: 'user',
            content: `Documento di studio:\n\n${source}\n\nGenera esattamente ${count} domande aperte.`,
          },
        ],
        format: 'json',
        options: { temperature: 0.35, num_ctx: settings.numCtx, keep_alive: settings.keepAlive },
        signal: controller.signal,
      })
      const parsed = parseOpenQuestions(response.content)
      if (!parsed.length) throw new Error('Il modello non ha prodotto domande aperte leggibili.')
      setQuestions(parsed)
      setAnswers(parsed.map(() => ''))
      setEvaluations(parsed.map(() => null))
    } catch (caught) {
      if (abortRef.current !== controller) return
      const failure = caught as Error
      if (failure.name !== 'AbortError') setError(failure.message || t('open.generationFailed'))
    } finally {
      if (abortRef.current !== controller) return
      setLoading(false)
      abortRef.current = null
    }
  }, [count, files, model, settings])

  useEffect(() => {
    generateRef.current = generate
  }, [generate])

  useEffect(() => {
    void generateRef.current()
    return () => abortRef.current?.abort()
  }, [])

  const evaluate = async () => {
    const question = questions[index]
    const answer = answers[index]?.trim()
    if (!question || !answer || evaluating) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setEvaluating(true)
    setError(null)
    try {
      const response = await completeAI(settings, {
        model,
        system: OPEN_EVAL_SYSTEM,
        messages: [
          {
            role: 'user',
            content: `Domanda: ${question.domanda}\n\nCriteri attesi: ${question.criteri}\n\nRisposta dello studente:\n${answer}`,
          },
        ],
        format: 'json',
        options: { temperature: 0.2, num_ctx: settings.numCtx, keep_alive: settings.keepAlive },
        signal: controller.signal,
      })
      const evaluation = parseEvaluation(response.content)
      if (!evaluation) throw new Error('Valutazione non leggibile. Riprova.')
      setEvaluations((current) => current.map((item, position) => (position === index ? evaluation : item)))
    } catch (caught) {
      const failure = caught as Error
      if (failure.name !== 'AbortError') setError(failure.message || t('open.evalFailed'))
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setEvaluating(false)
      }
    }
  }

  const next = () => {
    if (index + 1 >= questions.length) setFinished(true)
    else setIndex((current) => current + 1)
  }

  const question = questions[index]
  const evaluation = evaluations[index]
  const answered = answers.filter((answer) => answer.trim()).length
  const scored = evaluations.filter((item): item is OpenEvaluation => Boolean(item))
  const average = scored.length ? scored.reduce((sum, item) => sum + item.punteggio, 0) / scored.length : 0

  return (
    <Modal
      title="Domande aperte"
      subtitle="Rispondi con parole tue; L.U.N.A. valuta la risposta e ti dice come migliorarla."
      onClose={onClose}
      wide
    >
      <div className="generator-controls">
        <label>
          Domande
          <select value={count} onChange={(event) => setCount(Number(event.target.value))}>
            {[2, 3, 4, 5, 6, 8, 10].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="ghost-button" disabled={loading || evaluating} onClick={() => void generate()}>
          <RotateCcw size={14} /> Rigenera
        </button>
      </div>

      {loading && (
        <div className="study-loading">
          <Sparkles size={24} className="spin" />
          <p>L.U.N.A. sta preparando le domande aperte…</p>
        </div>
      )}

      {error && <div className="chat-error">{error}</div>}

      {finished && !loading && (
        <div className="quiz-result">
          <Trophy size={28} />
          <h3>{average.toFixed(1)} / 10</h3>
          <p>
            {answered} risposte su {questions.length} · {scored.length} valutate
          </p>
          <div className="open-review">
            {questions.map((item, position) => (
              <div key={position} className="quiz-review-item">
                <strong>{item.domanda}</strong>
                <p>{evaluations[position]?.giudizio ?? t('open.noEvaluation')}</p>
                {evaluations[position]?.miglioramento && <span>{evaluations[position]?.miglioramento}</span>}
              </div>
            ))}
          </div>
          <div className="study-navigation">
            <button type="button" className="ghost-button" onClick={() => void generate()}>
              <RotateCcw size={14} /> Nuove domande
            </button>
          </div>
        </div>
      )}

      {question && !loading && !finished && (
        <div className="open-wrap">
          <div className="quiz-top">
            <div className="study-progress">
              {questions.map((_, position) => (
                <button
                  key={position}
                  type="button"
                  className={`study-dot${position === index ? ' study-dot--active' : ''}${position < index ? ' study-dot--done' : ''}`}
                  aria-label={`Domanda ${position + 1}`}
                />
              ))}
            </div>
            <span className="muted">{index + 1} / {questions.length}</span>
          </div>

          <div className="quiz-question">
            <span className="section-label">// DOMANDA APERTA {index + 1}</span>
            <p>{question.domanda}</p>
          </div>

          <textarea
            className="open-answer"
            value={answers[index] ?? ''}
            onChange={(event) =>
              setAnswers((current) => current.map((item, position) => (position === index ? event.target.value : item)))
            }
            rows={7}
            placeholder={t('open.placeholder')}
            disabled={evaluating || Boolean(evaluation)}
          />

          {evaluation && (
            <div className="open-feedback">
              <div className="open-score">
                <strong>{evaluation.punteggio}/10</strong>
                <span>{evaluation.giudizio}</span>
              </div>
              {evaluation.miglioramento && <p>{evaluation.miglioramento}</p>}
            </div>
          )}

          <div className="study-navigation">
            <span className="muted">{answers[index]?.trim().length ?? 0} caratteri</span>
            {evaluation ? (
              <button type="button" className="primary-button" onClick={next}>
                {index + 1 >= questions.length ? 'Vedi risultato' : 'Prossima domanda'} <ChevronRight size={14} />
              </button>
            ) : (
              <button
                type="button"
                className="primary-button"
                disabled={!answers[index]?.trim() || evaluating}
                onClick={() => void evaluate()}
              >
                {evaluating ? 'Valuto…' : (
                  <>
                    <Check size={14} /> Valuta risposta
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
