import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent } from 'react'
import {
  ArrowUp,
  BookOpen,
  Brain,
  Check,
  Copy,
  FileQuestion,
  ImagePlus,
  Mic,
  Paperclip,
  Pencil,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'

import type { SlashCommand } from '../lib/commands'
import { extractImage } from '../lib/files'
import type { ChatSettings } from '../lib/settings'
import { dictationSupported, startDictation } from '../lib/speech'
import type { Artifact, ChatMessage, ContextFile, ContextImage, SourceRef } from '../lib/types'
import { Markdown } from './Markdown'
import { ToolCard } from './ToolCard'

interface ChatProps {
  commands: SlashCommand[]
  sessionTitle: string
  messages: ChatMessage[]
  draft: string
  onDraft: (value: string) => void
  files: ContextFile[]
  images: ContextImage[]
  models: string[]
  model: string
  settings: ChatSettings
  streaming: boolean
  error: string | null
  status: string | null
  ragMode: 'semantico' | 'lessicale' | null
  trimmedNotice: number
  contextUsage: number
  speakEnabled: boolean
  online: boolean
  deepReasoning: boolean
  onToggleDeepReasoning: () => void
  onSpeakToggle: () => void
  onSend: (text: string) => void
  onStop: () => void
  onFile: (file: File) => void
  onImage: (image: ContextImage) => void
  onRemoveFile: (name: string) => void
  onRemoveImage: (name: string) => void
  onEdit: (message: ChatMessage) => void
  onRegenerate: () => void
  onRegenerateWith: (model: string) => void
  onVerify: (message: ChatMessage) => void
  onArtifact: (artifact: Artifact, index: number) => void
  onSource: (source: SourceRef) => void
  onStudy: () => void
  onQuiz: () => void
  onOpenQuestions: () => void
  onMemory: () => void
  onInspector: () => void
  onSettings: () => void
  onClear: () => void
  onSlashAction: (action: 'studio' | 'quiz' | 'open' | 'clear') => void
}

const SUGGESTIONS = [
  'Spiegami la fotosintesi in modo semplice',
  'Fai un riassunto del documento allegato',
  'Crea una tabella con i concetti principali',
]

export function Chat({
  commands,
  sessionTitle,
  messages,
  draft,
  onDraft,
  files,
  images,
  models,
  model,
  settings,
  streaming,
  error,
  status,
  ragMode,
  trimmedNotice,
  contextUsage,
  speakEnabled,
  online,
  deepReasoning,
  onToggleDeepReasoning,
  onSpeakToggle,
  onSend,
  onStop,
  onFile,
  onImage,
  onRemoveFile,
  onRemoveImage,
  onEdit,
  onRegenerate,
  onRegenerateWith,
  onVerify,
  onArtifact,
  onSource,
  onStudy,
  onQuiz,
  onOpenQuestions,
  onMemory,
  onInspector,
  onSettings,
  onClear,
  onSlashAction,
}: ChatProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const imageRef = useRef<HTMLInputElement>(null)
  const dictationRef = useRef<{ stop: () => void } | null>(null)
  const [listening, setListening] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [regenFor, setRegenFor] = useState<string | null>(null)

  useEffect(() => {
    const element = scrollRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [messages])

  const slashMatches = draft.startsWith('/')
    ? commands.filter((command) => command.command.startsWith(draft.toLowerCase().split(' ')[0]))
    : []

  const applyCommand = (command: SlashCommand) => {
    if (command.action) {
      onSlashAction(command.action)
      onDraft('')
      return
    }
    onDraft(command.prompt ?? '')
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const text = draft.trim()
    if (!text) return
    const exact = commands.find((command) => command.command === text.toLowerCase())
    if (exact?.action) {
      onSlashAction(exact.action)
      onDraft('')
      return
    }
    if (exact?.prompt) {
      onSend(exact.prompt)
      onDraft('')
      return
    }
    onSend(text)
    onDraft('')
  }

  const handlePaste = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const imageItem = Array.from(event.clipboardData.items).find((item) => item.type.startsWith('image/'))
    if (!imageItem) return
    event.preventDefault()
    const file = imageItem.getAsFile()
    if (!file) return
    try {
      const data = await extractImage(file)
      onImage({ name: `incolla-${Date.now()}.jpg`, base64: data.base64 })
    } catch {
      return
    }
  }

  const handleDrop = async (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    const dropped = Array.from(event.dataTransfer.files)
    for (const file of dropped) {
      if (file.type.startsWith('image/')) {
        try {
          const data = await extractImage(file)
          onImage({ name: data.name, base64: data.base64 })
        } catch {
          continue
        }
      } else {
        onFile(file)
      }
    }
  }

  const toggleDictation = () => {
    if (listening) {
      dictationRef.current?.stop()
      setListening(false)
      return
    }
    if (!dictationSupported()) return
    dictationRef.current = startDictation(
      (text) => onDraft(`${draft}${draft ? ' ' : ''}${text}`),
      () => setListening(false),
      () => {
        dictationRef.current = null
        setListening(false)
      },
    )
    setListening(true)
  }

  const copy = async (message: ChatMessage) => {
    await navigator.clipboard.writeText(message.content)
    setCopiedId(message.id)
    window.setTimeout(() => setCopiedId(null), 1200)
  }

  const openCitation = (message: ChatMessage, page: number) => {
    const source = message.sources?.find((item) => item.page === page)
    if (source) {
      onSource(source)
      return
    }
    const file = files.find((item) => item.source)
    if (file) {
      onSource({ label: `${file.name} · pag. ${page}`, text: '', file: file.name, page })
    }
  }

  return (
    <div
      className={`chat-shell${dragging ? ' chat-shell--dragging' : ''}`}
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => void handleDrop(event)}
    >
      <header className="chat-header">
        <div className="chat-header-left">
          <span className="section-label">// SESSIONE ATTIVA</span>
          <span className="session-title-line">{sessionTitle}</span>
          <div className="chat-tags">
            {ragMode && <span className="tag tag--rag">RAG · {ragMode}</span>}
            {trimmedNotice > 0 && <span className="trim-badge">{trimmedNotice} vecchi rimossi</span>}
            <span className="tag tag--ready">{model}</span>
          </div>
        </div>
        <div className="context-gauge" title="Contesto stimato">
          <div className="context-gauge-track">
            <div style={{ width: `${Math.min(100, contextUsage)}%` }} />
          </div>
          <small>{contextUsage.toFixed(0)}%</small>
        </div>
        <div className="chat-header-actions">
          <button type="button" className="icon-button" aria-label="Impostazioni rapide" onClick={onSettings}>
            <Settings2 size={14} />
          </button>
          <button
            type="button"
            className={`ghost-button${deepReasoning ? ' ghost-button--active' : ''}`}
            title="Ragionamento profondo"
            aria-pressed={deepReasoning}
            onClick={onToggleDeepReasoning}
          >
            <Brain size={14} /> {deepReasoning ? 'Deep on' : 'Deep'}
          </button>
          <button
            type="button"
            className="ghost-button"
            disabled={files.length === 0}
            title={files.length ? 'Flashcard dal documento' : 'Allega un documento per usare Studio'}
            aria-label="Apri modalità studio"
            onClick={onStudy}
          >
            <BookOpen size={14} /> Studio
          </button>
          <button
            type="button"
            className="ghost-button"
            disabled={files.length === 0}
            title={files.length ? 'Quiz dal documento' : 'Allega un documento per usare Quiz'}
            aria-label="Apri quiz"
            onClick={onQuiz}
          >
            <Sparkles size={14} /> Quiz
          </button>
          <button
            type="button"
            className="ghost-button"
            disabled={files.length === 0}
            title={files.length ? 'Domande aperte dal documento' : 'Allega un documento per usare le domande aperte'}
            aria-label="Apri domande aperte"
            onClick={onOpenQuestions}
          >
            <FileQuestion size={14} /> Aperte
          </button>
          <button type="button" className="ghost-button" aria-label="Memoria sessione" onClick={onMemory}>
            <Brain size={14} /> Memoria
          </button>
          <button
            type="button"
            className="ghost-button"
            aria-label="Ispeziona contesto"
            onClick={onInspector}
          >
            <RefreshCw size={14} /> Inspector
          </button>
          <button type="button" className="ghost-button" aria-label="Impostazioni" onClick={onSettings}>
            <Settings2 size={14} /> Impostazioni
          </button>
        </div>
      </header>

      <div className="messages" ref={scrollRef}>
        {messages.length === 0 && (
          <div className="empty-chat">
            <div className="empty-chat-orb" />
            <h2>Da dove iniziamo?</h2>
            <p>Scrivi un messaggio, allega un documento o usa una delle domande qui sotto.</p>
            <div className="suggestions">
              {SUGGESTIONS.map((suggestion) => (
                <button key={suggestion} type="button" onClick={() => onSend(suggestion)}>
                  {suggestion} <ArrowUp size={13} />
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((message) => (
          <article key={message.id} className={`message message--${message.role}`}>
            <div className="message-avatar">{message.role === 'user' ? 'T' : 'L'}</div>
            <div className="message-main">
              <div className="message-meta">
                <strong>{message.role === 'user' ? 'Tu' : 'L.U.N.A.'}</strong>
                <span>{message.time}</span>
                {message.model && message.role === 'assistant' && <span className="tag">{message.model}</span>}
                {message.latencyMs !== undefined && <span className="muted">{message.latencyMs} ms</span>}
              </div>

              {message.files && message.files.length > 0 && (
                <div className="message-files">
                  {message.files.map((name) => (
                    <span key={name} className="tag">
                      {name}
                    </span>
                  ))}
                </div>
              )}

              {message.imageData && message.imageData.length > 0 && (
                <div className="message-images">
                  {message.imageData.map((base64, index) => (
                    <img key={index} src={`data:image/jpeg;base64,${base64}`} alt={`Allegato ${index + 1}`} />
                  ))}
                </div>
              )}

              {message.role === 'assistant' && message.thinking && (
                <Reasoning
                  text={message.thinking}
                  live={streaming && messages[messages.length - 1]?.id === message.id}
                  autoOpen={!message.content}
                />
              )}

              {message.role === 'assistant' && message.content ? (
                <Markdown
                  content={message.content}
                  onArtifact={onArtifact}
                  onCitation={(page) => openCitation(message, page)}
                />
              ) : (
                <p className="message-plain">{message.content}</p>
              )}

              {message.sources && message.sources.length > 0 && (
                <div className="source-list">
                  {message.sources.map((source, index) => (
                    <button key={`${source.label}-${index}`} type="button" onClick={() => onSource(source)}>
                      {source.label}
                    </button>
                  ))}
                </div>
              )}

              {message.toolRuns && message.toolRuns.length > 0 && (
                <div className="tool-runs">
                  {message.toolRuns.map((run) => (
                    <ToolCard key={run.id} run={run} />
                  ))}
                </div>
              )}

              {message.role === 'assistant' && message.citationCheck && message.citationCheck.total > 0 && (
                <button
                  type="button"
                  className={`citation-badge${message.citationCheck.missing.length ? ' citation-badge--warn' : ' citation-badge--ok'}`}
                  onClick={() => onVerify(message)}
                  title={message.citationCheck.note}
                >
                  {message.citationCheck.missing.length ? <ShieldAlert size={13} /> : <ShieldCheck size={13} />}
                  {message.citationCheck.valid}/{message.citationCheck.total} citazioni
                </button>
              )}

              {message.stats && (
                <div className="message-stats">
                  {message.stats.promptTokens} · {message.stats.generatedTokens} ·{' '}
                  {(() => {
                    const seconds = message.stats!.evalDuration / 1e9
                    return seconds > 0
                      ? `${(message.stats!.generatedTokens / seconds).toFixed(0)} tok/s`
                      : '— tok/s'
                  })()}{' '}
                  · {Math.round(message.stats.promptEvalDuration / 1e6)} ms
                </div>
              )}

              {message.stats?.doneReason === 'length' && (
                <div className="message-truncated">TRONCATO · limite contesto raggiunto</div>
              )}

              <div className="message-controls">
                <button type="button" onClick={() => void copy(message)} title="Copia">
                  {copiedId === message.id ? <Check size={13} /> : <Copy size={13} />}
                </button>
                {message.role === 'user' && (
                  <button type="button" onClick={() => onEdit(message)} title="Modifica">
                    <Pencil size={13} />
                  </button>
                )}
                {message.role === 'assistant' && messages[messages.length - 1]?.id === message.id && (
                  <>
                    <button type="button" onClick={onRegenerate} title="Rigenera">
                      <RotateCcw size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegenFor(regenFor === message.id ? null : message.id)}
                      title="Rigenera con un altro modello"
                      aria-expanded={regenFor === message.id}
                    >
                      <RefreshCw size={13} />
                    </button>
                    {regenFor === message.id && (
                      <div className="regen-menu">
                        {models.length === 0 ? (
                          <span className="muted">Nessun modello</span>
                        ) : (
                          models.map((name) => (
                            <button
                              key={name}
                              type="button"
                              className={name === model ? 'regen-menu-item regen-menu-item--active' : 'regen-menu-item'}
                              onClick={() => {
                                setRegenFor(null)
                                onRegenerateWith(name)
                              }}
                            >
                              {name}
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </>
                )}
                {message.role === 'assistant' && message.content && (
                  <button type="button" onClick={() => onVerify(message)} title="Verifica citazioni e coerenza">
                    <ShieldCheck size={13} />
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}

        {streaming && (
          <div className="stream-indicator">
            <span /> <span /> <span />{' '}
            {messages[messages.length - 1]?.thinking && !messages[messages.length - 1]?.content
              ? 'L.U.N.A. sta ragionando…'
              : 'L.U.N.A. sta scrivendo…'}
          </div>
        )}

        {error && <div className="chat-error">{error}</div>}
      </div>

      <form className="composer" onSubmit={submit}>
        {(files.length > 0 || images.length > 0) && (
          <div className="attachments">
            {files.map((file) => (
              <span key={file.name} className="attachment-chip">
                {file.name}
                <button type="button" onClick={() => onRemoveFile(file.name)} aria-label={`Rimuovi ${file.name}`}>
                  <X size={12} />
                </button>
              </span>
            ))}
            {images.map((image) => (
              <span key={image.name} className="attachment-chip attachment-chip--image">
                {image.name}
                <button type="button" onClick={() => onRemoveImage(image.name)} aria-label={`Rimuovi ${image.name}`}>
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        {!online && settings.provider !== 'byok' && <div className="error-banner">Backend non raggiungibile. Riavvia L.U.N.A. (se usi Ollama: avvia `ollama serve`).</div>}
        {!online && settings.provider === 'byok' && <div className="error-banner">Configura provider BYOK in Impostazioni (Base URL + API key + modello).</div>}
        {status && !error && <div className="status-banner">{status}</div>}
        {error && <div className="error-banner">{error}</div>}

        {slashMatches.length > 0 && (
          <div className="slash-menu">
            {slashMatches.map((command) => (
              <button
                key={command.command}
                type="button"
                onClick={() => applyCommand(command)}
              >
                <strong>{command.command}</strong>
                <span>{command.description}</span>
              </button>
            ))}
          </div>
        )}

        <textarea
          id="message-input"
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
          onPaste={(event) => void handlePaste(event)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && slashMatches.length && draft.startsWith('/')) {
              event.preventDefault()
              applyCommand(slashMatches[0])
            }
          }}
          placeholder={streaming ? 'L.U.N.A. sta rispondendo…' : 'Scrivi a L.U.N.A. · / per i comandi'}
          rows={2}
        />

        <div className="composer-actions">
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.txt,.md,.csv,.json,.js,.ts,.tsx,.jsx,.html,.css,.py,.java,.cpp,.c,.xml,.yml,.yaml"
            hidden
            onChange={(event) => {
              const files = Array.from(event.target.files ?? [])
              if (files[0]) onFile(files[0])
              event.target.value = ''
            }}
          />
          <input
            ref={imageRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              const file = Array.from(event.target.files ?? [])[0]
              if (!file) return
              void extractImage(file)
                .then((data) => onImage({ name: data.name, base64: data.base64 }))
                .catch(() => undefined)
              event.target.value = ''
            }}
          />

          <div className="composer-tools">
            <button type="button" className="icon-button" title="Allega documento" onClick={() => fileRef.current?.click()}>
              <Paperclip size={16} />
            </button>
            <button type="button" className="icon-button" title="Allega immagine" onClick={() => imageRef.current?.click()}>
              <ImagePlus size={16} />
            </button>
            {dictationSupported() && (
              <button
                type="button"
                className={`icon-button${listening ? ' icon-button--live' : ''}`}
                title="Dettatura vocale"
                onClick={toggleDictation}
              >
                <Mic size={16} />
              </button>
            )}
            <button
              type="button"
              className={`icon-button${speakEnabled ? ' icon-button--live' : ''}`}
              aria-label="Risposte vocali"
              title="Risposte vocali"
              onClick={onSpeakToggle}
            >
              {speakEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
            <button type="button" className="icon-button" title="Cancella chat" onClick={onClear}>
              <X size={16} />
            </button>
          </div>

          <span className="composer-hint">⏎ invia · ⇧⏎ nuova riga</span>

          {streaming && (
            <button type="button" className="composer-button composer-button--stop" onClick={onStop}>
              <Square size={15} /> Ferma
            </button>
          )}
          <button type="submit" className="composer-button" disabled={!draft.trim()}>
            {streaming ? 'Accoda' : 'Invia'} <ArrowUp size={15} />
          </button>
        </div>
      </form>

      <div className="composer-settings-note">
        {settings.temperature.toFixed(2)} · {settings.numCtx} token · {settings.keepAlive} · {files.length} file · {images.length} immagini
      </div>
    </div>
  )
}

function Reasoning({ text, live, autoOpen }: { text: string; live: boolean; autoOpen: boolean }) {
  const [open, setOpen] = useState(autoOpen)
  return (
    <details className="reasoning" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <Brain size={13} /> Ragionamento
        {live && <span className="reasoning-live">in corso…</span>}
      </summary>
      <pre className="reasoning-text">{text}</pre>
    </details>
  )
}
