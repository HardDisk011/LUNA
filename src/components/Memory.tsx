import { useCallback, useRef, useState } from 'react'
import { Brain, Plus, RefreshCw, Save, Trash2 } from 'lucide-react'

import { completeAI } from '../lib/ai'
import { useI18n } from '../lib/i18n'
import type { ChatSettings } from '../lib/settings'
import type { ChatMessage } from '../lib/types'
import { Modal } from './Modal'

interface MemoryProps {
  messages: ChatMessage[]
  model: string
  settings: ChatSettings
  summary: string
  facts: string[]
  onChange: (summary: string, facts: string[]) => void
  onClose: () => void
}

export function Memory({ messages, model, settings, summary, facts, onChange, onClose }: MemoryProps) {
  const [draftSummary, setDraftSummary] = useState(summary)
  const [draftFacts, setDraftFacts] = useState(facts)
  const [newFact, setNewFact] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { t } = useI18n()
  const abortRef = useRef<AbortController | null>(null)

  const generate = useCallback(async () => {
    if (!messages.length) {
      setError(t('memory.noMessages'))
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError(null)
    const transcript = messages
      .map((message) => `${message.role === 'user' ? 'Utente' : 'L.U.N.A.'}: ${message.content}`)
      .join('\n\n')
      .slice(-14000)
    try {
      const response = await completeAI(settings, {
        model,
        system: `Sei L.U.N.A. Devi conservare la memoria di una conversazione.
Rispondi SOLO con JSON valido: {"summary":"...","facts":["..."]}.
Il riassunto deve essere breve, massimo 120 parole. I facts sono informazioni stabili e utili da ricordare, massimo 8, ognuno massimo 20 parole.`,
        messages: [{ role: 'user', content: `Conversazione:\n\n${transcript}` }],
        format: 'json',
        options: { temperature: 0.2, num_ctx: settings.numCtx, keep_alive: settings.keepAlive },
        signal: controller.signal,
      })
      const start = response.content.indexOf('{')
      const end = response.content.lastIndexOf('}')
      const parsed = JSON.parse(
        start >= 0 && end > start ? response.content.slice(start, end + 1) : response.content,
      ) as { summary?: unknown; facts?: unknown }
      if (typeof parsed.summary === 'string') setDraftSummary(parsed.summary.trim())
      if (Array.isArray(parsed.facts)) {
        setDraftFacts(parsed.facts.filter((fact): fact is string => typeof fact === 'string' && Boolean(fact.trim())).slice(0, 8))
      }
    } catch (caught) {
      const failure = caught as Error
      if (failure.name !== 'AbortError') setError(failure.message || t('memory.generationFailed'))
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setLoading(false)
      }
    }
  }, [messages, model, settings])

  const addFact = () => {
    const fact = newFact.trim()
    if (!fact) return
    setDraftFacts((current) => [...current, fact].slice(0, 12))
    setNewFact('')
  }

  return (
    <Modal
      title={t('memory.title')}
      subtitle={t('memory.subtitle')}
      onClose={() => {
        abortRef.current?.abort()
        onClose()
      }}
      wide
    >
      <section className="settings-section">
        <div className="memory-head">
          <h3>{t('memory.summary')}</h3>
          <button type="button" className="ghost-button" disabled={loading} onClick={() => void generate()}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> {loading ? t('memory.generating') : t('memory.summarize')}
          </button>
        </div>
        <textarea
          className="settings-textarea"
          value={draftSummary}
          onChange={(event) => setDraftSummary(event.target.value)}
          rows={5}
          placeholder={t('memory.summaryPlaceholder')}
        />
      </section>

      <section className="settings-section">
        <h3>{t('memory.facts')}</h3>
        <div className="preset-save-row">
          <input
            value={newFact}
            onChange={(event) => setNewFact(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') addFact()
            }}
            placeholder={t('memory.factPlaceholder')}
            aria-label={t('memory.newFactAria')}
          />
          <button type="button" className="ghost-button" disabled={!newFact.trim()} onClick={addFact}>
            <Plus size={14} /> {t('memory.add')}
          </button>
        </div>
        {draftFacts.length === 0 ? (
          <p className="settings-hint">{t('memory.noFacts')}</p>
        ) : (
          <div className="preset-list">
            {draftFacts.map((fact, index) => (
              <div key={`${fact}-${index}`} className="preset-item">
                <span>{fact}</span>
                <button
                  type="button"
                  className="icon-button"
                  title={t('memory.removeFact')}
                  onClick={() => setDraftFacts((current) => current.filter((_, position) => position !== index))}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {error && <div className="chat-error">{error}</div>}

      <div className="modal-actions">
        <button type="button" className="ghost-button" onClick={() => setDraftFacts([])}>
          <Trash2 size={14} /> {t('memory.clearFacts')}
        </button>
        <button
          type="button"
          className="primary-button"
          onClick={() => {
            onChange(draftSummary.trim(), draftFacts)
            onClose()
          }}
        >
          <Save size={14} /> {t('memory.save')}
        </button>
      </div>

      <div className="memory-note">
        <Brain size={14} /> {draftSummary ? t('memory.active') : t('memory.empty')} · {t('memory.factsCount', { count: draftFacts.length })}
      </div>
    </Modal>
  )
}
