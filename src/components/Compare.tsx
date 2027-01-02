import { useEffect, useRef, useState } from 'react'
import { Columns3, Copy, MessageSquarePlus, Square } from 'lucide-react'

import { copyText } from '../lib/clipboard'
import { formatRetrieved, retrieve, type ContextIndex } from '../lib/rag'
import { type OllamaModel } from '../lib/ollama'
import { streamAI } from '../lib/ai'
import type { ChatSettings } from '../lib/settings'
import type { Artifact, ChatStats, ContextFile } from '../lib/types'
import { useI18n } from '../lib/i18n'
import { Modal } from './Modal'
import { Markdown } from './Markdown'

interface CompareProps {
  models: OllamaModel[]
  activeModel: string
  settings: ChatSettings
  files: ContextFile[]
  contextIndex: ContextIndex | null
  onInsert: (content: string, model: string) => void
  onArtifact: (artifact: Artifact) => void
  onClose: () => void
}

interface SideState {
  content: string
  stats: ChatStats | null
  error: string | null
  loading: boolean
}

const emptySide = (): SideState => ({ content: '', stats: null, error: null, loading: false })

export function Compare({
  models,
  activeModel,
  settings,
  files,
  contextIndex,
  onInsert,
  onArtifact,
  onClose,
}: CompareProps) {
  const { t } = useI18n()
  const names = models.map((model) => model.name)
  const [leftModel, setLeftModel] = useState(names.includes(activeModel) ? activeModel : names[0] ?? activeModel)
  const [rightModel, setRightModel] = useState(names.find((name) => name !== leftModel) ?? leftModel)
  const [prompt, setPrompt] = useState('')
  const [sides, setSides] = useState<[SideState, SideState]>([emptySide(), emptySide()])
  const [copied, setCopied] = useState<number | null>(null)
  const controllers = useRef<AbortController[]>([])

  useEffect(() => () => controllers.current.forEach((controller) => controller.abort()), [])

  const stop = () => {
    controllers.current.forEach((controller) => controller.abort())
    controllers.current = []
    setSides((current) => current.map((side) => ({ ...side, loading: false })) as [SideState, SideState])
  }

  const run = async () => {
    const text = prompt.trim()
    if (!text || sides.some((side) => side.loading) || !names.length) return
    stop()
    const abortions = [new AbortController(), new AbortController()]
    controllers.current = abortions
    setSides([
      { content: '', stats: null, error: null, loading: true },
      { content: '', stats: null, error: null, loading: true },
    ])

    let reference = ''
    if (contextIndex) {
      try {
        reference = formatRetrieved(await retrieve(contextIndex, text, 4, abortions[0].signal))
      } catch {
        reference = ''
      }
    }
    const system = [settings.systemPrompt, reference ? `Documento di riferimento:\n${reference}` : '']
      .filter(Boolean)
      .join('\n\n')

    const targets = [leftModel, rightModel]
    await Promise.all(
      targets.map(async (model, position) => {
        try {
          const result = await streamAI(settings, {
            model,
            system,
            messages: [{ role: 'user', content: text }],
            options: {
              temperature: settings.temperature,
              num_ctx: settings.numCtx,
              keep_alive: settings.keepAlive,
            },
            signal: abortions[position].signal,
            onContent: (content) => {
              setSides((current) =>
                current.map((side, index) =>
                  index === position ? { ...side, content } : side,
                ) as [SideState, SideState],
              )
            },
          })
          setSides((current) =>
            current.map((side, index) =>
              index === position
                ? { ...side, content: result.content, stats: result.stats, loading: false }
                : side,
            ) as [SideState, SideState],
          )
        } catch (caught) {
          const failure = caught as Error
          setSides((current) =>
            current.map((side, index) =>
              index === position
                ? {
                    ...side,
                    loading: false,
                    error: failure.name === 'AbortError' ? 'Interrotto.' : failure.message,
                  }
                : side,
            ) as [SideState, SideState],
          )
        }
      }),
    )
    controllers.current = []
  }

  const copy = async (content: string, position: number) => {
    await copyText(content)
    setCopied(position)
    window.setTimeout(() => setCopied(null), 1200)
  }

  const busy = sides.some((side) => side.loading)

  return (
    <Modal
      title={t('compare.title')}
      subtitle={t('compare.subtitle')}
      onClose={() => {
        stop()
        onClose()
      }}
      wide
    >
      <div className="compare-setup">
        <select value={leftModel} onChange={(event) => setLeftModel(event.target.value)} aria-label={t('compare.leftModel')}>
          {names.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <select value={rightModel} onChange={(event) => setRightModel(event.target.value)} aria-label={t('compare.rightModel')}>
          {names.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>

      <textarea
        className="compare-prompt"
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        rows={3}
        placeholder={t('compare.placeholder')}
      />
      {files.length > 0 && contextIndex && (
        <p className="settings-hint">{t('compare.docsHint')}</p>
      )}

      <div className="compare-actions">
        {busy ? (
          <button type="button" className="composer-button composer-button--stop" onClick={stop}>
            <Square size={14} /> {t('compare.stop')}
          </button>
        ) : (
          <button type="button" className="primary-button" disabled={!prompt.trim() || !names.length} onClick={() => void run()}>
            <Columns3 size={14} /> {t('compare.run')}
          </button>
        )}
      </div>

      <div className="compare-grid">
        {sides.map((side, position) => (
          <section key={position} className="compare-column">
            <header>
              <strong>{position === 0 ? leftModel : rightModel}</strong>
              {side.stats && <span>{Math.round(side.stats.evalDuration / 1e6)} ms</span>}
            </header>
            <div className="compare-result">
              {side.error ? (
                <div className="chat-error">{side.error}</div>
              ) : side.content ? (
                <Markdown content={side.content} onArtifact={(artifact) => onArtifact(artifact)} />
              ) : (
                <span className="muted">{t('compare.waiting')}</span>
              )}
            </div>
            <div className="compare-column-actions">
              <button type="button" className="ghost-button" disabled={!side.content} onClick={() => void copy(side.content, position)}>
                <Copy size={13} /> {copied === position ? t('compare.copied') : t('compare.copy')}
              </button>
              <button
                type="button"
                className="ghost-button"
                disabled={!side.content || busy}
                onClick={() => onInsert(side.content, position === 0 ? leftModel : rightModel)}
              >
                <MessageSquarePlus size={13} /> {t('compare.toChat')}
              </button>
            </div>
          </section>
        ))}
      </div>
    </Modal>
  )
}
