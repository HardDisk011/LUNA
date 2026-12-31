import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, RotateCcw, Sparkles, Trophy, X } from 'lucide-react'

import { completeAI } from '../lib/ai'
import { useI18n } from '../lib/i18n'
import { parseQuiz, type QuizQuestion } from '../lib/markdown'
import { QUIZ_SYSTEM } from '../lib/persona'
import type { ChatSettings } from '../lib/settings'
import type { ContextFile } from '../lib/types'
import { Modal } from './Modal'

interface QuizProps {
  files: ContextFile[]
  model: string
  settings: ChatSettings
  onClose: () => void
}

export function Quiz({ files, model, settings, onClose }: QuizProps) {
  const { t } = useI18n()
  const [questions, setQuestions] = useState<QuizQuestion[]>([])
  const [count, setCount] = useState(5)
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [score, setScore] = useState(0)
  const [wrong, setWrong] = useState<QuizQuestion[]>([])
  const [startedAt, setStartedAt] = useState(Date.now())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [finished, setFinished] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const generateRef = useRef<() => Promise<void>>(async () => {})

  const generate = useCallback(async () => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError(null)
    setQuestions([])
    setIndex(0)
    setSelected(null)
    setScore(0)
    setWrong([])
    setFinished(false)
    setStartedAt(Date.now())

    const source = files
      .map((file) => `--- ${file.name} ---\n${file.text}`)
      .join('\n\n')
      .slice(0, 16000)

    try {
      const response = await completeAI(settings, {
        model,
        system: QUIZ_SYSTEM,
        messages: [
          {
            role: 'user',
            content: `Documento di studio:\n\n${source}\n\nGenera esattamente ${count} domande a scelta multipla.`,
          },
        ],
        format: 'json',
        options: {
          temperature: 0.3,
          num_ctx: settings.numCtx,
          keep_alive: settings.keepAlive,
        },
        signal: controller.signal,
      })
      const parsed = parseQuiz(response.content)
      if (!parsed.length) throw new Error(t('quiz.noQuestions'))
      setQuestions(parsed)
    } catch (caught) {
      if (abortRef.current !== controller) return
      const failure = caught as Error
      if (failure.name !== 'AbortError') setError(failure.message || t('quiz.generationFailed'))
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

  const answer = (option: number) => {
    const question = questions[index]
    if (selected !== null || !question) return
    setSelected(option)
    if (option === question.corretta) setScore((current) => current + 1)
    else setWrong((current) => [...current, question])
  }

  const next = () => {
    if (index + 1 >= questions.length) setFinished(true)
    else {
      setIndex((current) => current + 1)
      setSelected(null)
    }
  }

  const question = questions[index]
  const seconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000))

  return (
    <Modal
      title={t('quiz.title')}
      subtitle={t('quiz.subtitle')}
      onClose={onClose}
      wide
    >
      <div className="generator-controls">
        <label>
          {t('quiz.questions')}
          <select value={count} onChange={(event) => setCount(Number(event.target.value))}>
            {[3, 5, 8, 10, 12, 16, 20].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="ghost-button" disabled={loading} onClick={() => void generate()}>
          <RotateCcw size={14} /> {t('common.regenerate')}
        </button>
      </div>

      {loading && (
        <div className="study-loading">
          <Sparkles size={24} className="spin" />
          <p>{t('quiz.preparing')}</p>
        </div>
      )}

      {error && (
        <div className="study-error">
          <p>{error}</p>
          <button type="button" className="primary-button" onClick={() => void generate()}>
            <RotateCcw size={14} /> {t('quiz.retry')}
          </button>
        </div>
      )}

      {finished && !loading && (
        <div className="quiz-result">
          <Trophy size={28} />
          <h3>{score} / {questions.length}</h3>
          <p>{t('quiz.answeredIn', { seconds })}</p>
          {wrong.length > 0 ? (
            <div className="quiz-review">
              <h4>{t('quiz.toReview')}</h4>
              {wrong.map((item, position) => (
                <div key={position} className="quiz-review-item">
                  <strong>{item.domanda}</strong>
                  <span>{t('quiz.correctAnswer', { answer: item.opzioni[item.corretta] })}</span>
                  {item.spiegazione && <p>{item.spiegazione}</p>}
                </div>
              ))}
            </div>
          ) : (
            <p className="quiz-perfect">{t('quiz.perfect')}</p>
          )}
          <div className="study-navigation">
            <button type="button" className="ghost-button" onClick={() => void generate()}>
              <RotateCcw size={14} /> {t('quiz.newQuiz')}
            </button>
          </div>
        </div>
      )}

      {question && !loading && !finished && (
        <div className="quiz-wrap">
          <div className="quiz-top">
            <div className="study-progress">
              {questions.map((_, position) => (
                <button
                  key={position}
                  type="button"
                  className={`study-dot${position === index ? ' study-dot--active' : ''}${position < index ? ' study-dot--done' : ''}`}
                  aria-label={t('quiz.questionAria', { n: position + 1 })}
                />
              ))}
            </div>
            <span className="muted">{seconds}s · {score}/{questions.length}</span>
          </div>

          <div className="quiz-question">
            <span className="section-label">// {t('quiz.questionLabel', { n: index + 1 })}</span>
            <p>{question.domanda}</p>
          </div>

          <div className="quiz-options">
            {question.opzioni.map((option, optionIndex) => {
              const isCorrect = optionIndex === question.corretta
              const isSelected = selected === optionIndex
              const revealed = selected !== null
              return (
                <button
                  key={optionIndex}
                  type="button"
                  disabled={revealed}
                  className={`quiz-option${revealed && isCorrect ? ' quiz-option--ok' : ''}${revealed && isSelected && !isCorrect ? ' quiz-option--ko' : ''}`}
                  onClick={() => answer(optionIndex)}
                >
                  <span>{String.fromCharCode(65 + optionIndex)}</span>
                  {option}
                  {revealed && isCorrect && <Check size={14} />}
                  {revealed && isSelected && !isCorrect && <X size={14} />}
                </button>
              )
            })}
          </div>

          {selected !== null && (
            <div className="quiz-feedback">
              <p>
                {selected === question.corretta ? t('quiz.correct') : t('quiz.incorrect')} {question.spiegazione}
              </p>
              <button type="button" className="primary-button" onClick={next}>
                {index + 1 >= questions.length ? t('quiz.seeResult') : t('common.next')} <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
