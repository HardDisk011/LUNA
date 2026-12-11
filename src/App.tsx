import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Artifacts } from './components/Artifacts'
import { Benchmark } from './components/Benchmark'
import { Chat } from './components/Chat'
import { Compare } from './components/Compare'
import { Inspector } from './components/Inspector'
import { Intro } from './components/Intro'
import { Memory } from './components/Memory'
import { ModelManager } from './components/ModelManager'
import { ModelPicker } from './components/ModelPicker'
import { OpenQuestions } from './components/OpenQuestions'
import { Quiz } from './components/Quiz'
import { Sessions } from './components/Sessions'
import { Settings } from './components/Settings'
import { Study } from './components/Study'
import { runBenchmark } from './lib/benchmark'
import { SLASH_COMMANDS } from './lib/commands'
import { trimHistory, estimateTokens } from './lib/context'
import { extractFile } from './lib/files'
import { detectMachine, recommendedFromBenchmark, recommendedModel } from './lib/hardware'
import { downloadMetrics } from './lib/metrics'
import { parseArtifacts } from './lib/markdown'
import {
  DEFAULT_MODEL,
  checkOllama,
  deleteModel,
  listModels,
  pullModel,
  streamChat,
  type OllamaModel,
  type PullProgress,
} from './lib/ollama'
import { buildContextIndex, formatRetrieved, retrieve, sourceLabel, sourcePage } from './lib/rag'
import { loadSettings, saveSettings, type ChatSettings } from './lib/settings'
import {
  createSession,
  deleteSessionRecord,
  exportSession,
  exportSessions,
  importSessions,
  loadCurrentSessionId,
  loadSessions,
  saveCurrentSessionId,
  saveSession,
  sessionTitle,
  type ChatSession,
} from './lib/sessions'
import { loadPresets, presetCommands, savePresets, type PromptPreset } from './lib/presets'
import { playSound } from './lib/sound'
import { speak, stopSpeaking } from './lib/speech'
import type {
  Artifact,
  BenchmarkResult,
  ChatMessage,
  ContextFile,
  ContextImage,
  RequestSnapshot,
  SourceRef,
} from './lib/types'
import { timestamp, uid } from './lib/types'

const BENCH_KEY = 'luna-benchmarks'

function loadBenchmarks(): BenchmarkResult[] {
  try {
    const raw = localStorage.getItem(BENCH_KEY)
    return raw ? (JSON.parse(raw) as BenchmarkResult[]) : []
  } catch {
    return []
  }
}

export default function App() {
  const [showIntro, setShowIntro] = useState(true)
  const [online, setOnline] = useState(false)
  const [models, setModels] = useState<OllamaModel[]>([])
  const [activeModel, setActiveModel] = useState(
    () => localStorage.getItem('luna-model') ?? DEFAULT_MODEL,
  )
  const [settings, setSettings] = useState<ChatSettings>(() => loadSettings())
  const [speakEnabled, setSpeakEnabled] = useState(() => localStorage.getItem('luna-speak') === 'on')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [files, setFiles] = useState<ContextFile[]>([])
  const [images, setImages] = useState<ContextImage[]>([])
  const [streaming, setStreaming] = useState(false)
  const streamingRef = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [ragMode, setRagMode] = useState<'semantico' | 'lessicale' | null>(null)
  const [trimmedNotice, setTrimmedNotice] = useState(0)
  const [snapshot, setSnapshot] = useState<RequestSnapshot | null>(null)
  const pendingQueue = useRef<string[]>([])
  const [benchmarks, setBenchmarks] = useState<BenchmarkResult[]>(() => loadBenchmarks())
  const [runningBenchmark, setRunningBenchmark] = useState<string | null>(null)
  const [progress, setProgress] = useState<(PullProgress & { model: string }) | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [contextIndex, setContextIndex] = useState<Awaited<ReturnType<typeof buildContextIndex>> | null>(null)
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [sessionId, setSessionId] = useState(() => loadCurrentSessionId() ?? createSession(DEFAULT_MODEL).id)
  const [hydrated, setHydrated] = useState(false)
  const [presets, setPresets] = useState<PromptPreset[]>(() => loadPresets())
  const [memorySummary, setMemorySummary] = useState('')
  const [memoryFacts, setMemoryFacts] = useState<string[]>([])

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [sessionsOpen, setSessionsOpen] = useState(false)
  const [compareOpen, setCompareOpen] = useState(false)
  const [memoryOpen, setMemoryOpen] = useState(false)
  const [studyOpen, setStudyOpen] = useState(false)
  const [quizOpen, setQuizOpen] = useState(false)
  const [openQuestionsOpen, setOpenQuestionsOpen] = useState(false)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [benchmarkOpen, setBenchmarkOpen] = useState(false)
  const [managerOpen, setManagerOpen] = useState(false)
  const [artifacts, setArtifacts] = useState<{ items: Artifact[]; index: number } | null>(null)

  const streamAbort = useRef<AbortController | null>(null)
  const pullAbort = useRef<AbortController | null>(null)
  const indexAbort = useRef<AbortController | null>(null)
  const sessionsRef = useRef(sessions)

  useEffect(() => {
    sessionsRef.current = sessions
  }, [sessions])

  useEffect(() => {
    let alive = true
    const refresh = async () => {
      const status = await checkOllama()
      if (!alive) return
      setOnline(status)
      if (status) {
        const found = await listModels()
        if (!alive) return
        setModels(found)
        if (found.length && !found.some((model) => model.name === activeModel)) {
          setActiveModel(found[0].name)
        }
      }
    }
    void refresh()
    const id = window.setInterval(() => void refresh(), 15000)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [activeModel])

  useEffect(() => saveSettings(settings), [settings])
  useEffect(() => localStorage.setItem('luna-model', activeModel), [activeModel])
  useEffect(() => localStorage.setItem('luna-speak', speakEnabled ? 'on' : 'off'), [speakEnabled])
  useEffect(() => localStorage.setItem(BENCH_KEY, JSON.stringify(benchmarks)), [benchmarks])
  useEffect(() => savePresets(presets), [presets])

  useEffect(() => {
    let alive = true
    void loadSessions().then((found) => {
      if (!alive) return
      sessionsRef.current = found
      setSessions(found)
      const saved = found.find((session) => session.id === sessionId)
      if (saved) {
        setMessages(saved.messages)
        setFiles(saved.files)
        setImages(saved.images ?? [])
        setMemorySummary(saved.summary)
        setMemoryFacts(saved.facts)
        if (saved.model) setActiveModel(saved.model)
        setError(null)
        setSnapshot(null)
        setArtifacts(null)
      }
      setHydrated(true)
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (hydrated) saveCurrentSessionId(sessionId)
  }, [hydrated, sessionId])

  const persistSession = useCallback(() => {
    const current = sessionsRef.current
    const existing = current.find((session) => session.id === sessionId)
    const hasContent =
      messages.length > 0 || files.length > 0 || images.length > 0 || memorySummary || memoryFacts.length > 0
    if (!existing && !hasContent) return

    const now = Date.now()
    const next: ChatSession = {
      id: sessionId,
      title: existing && existing.title !== 'Nuova chat' ? existing.title : sessionTitle(messages),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      model: activeModel,
      messages,
      files,
      images,
      summary: memorySummary,
      facts: memoryFacts,
      tags: existing?.tags ?? [],
    }
    const updated = [next, ...current.filter((session) => session.id !== sessionId)].slice(0, 30)
    sessionsRef.current = updated
    setSessions(updated)
    void saveSession(next)
  }, [activeModel, files, images, memoryFacts, memorySummary, messages, sessionId])

  useEffect(() => {
    if (!hydrated) return
    const handle = window.setTimeout(persistSession, 400)
    return () => window.clearTimeout(handle)
  }, [hydrated, persistSession])

  useEffect(() => {
    const root = document.documentElement.dataset
    root.accent = settings.accent
    root.scale = settings.uiScale
    root.contrast = settings.highContrast ? 'high' : 'normal'
    root.motion = settings.reduceMotion ? 'reduced' : 'full'
  }, [settings])

  useEffect(() => {
    indexAbort.current?.abort()
    const controller = new AbortController()
    indexAbort.current = controller
    if (!files.length) {
      setContextIndex(null)
      setRagMode(null)
      return () => controller.abort()
    }
    void buildContextIndex(files, controller.signal)
      .then((index) => {
        if (indexAbort.current !== controller) return
        setContextIndex(index)
        setRagMode(index.mode)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [files])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        document.getElementById('message-input')?.focus()
      }
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'm') {
        event.preventDefault()
        setSettingsOpen((current) => !current)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const notify = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(null), 2800)
  }, [])

  const resetWorkspace = useCallback(() => {
    streamAbort.current?.abort()
    setMessages([])
    setFiles([])
    setImages([])
    setDraft('')
    setError(null)
    setSnapshot(null)
    setArtifacts(null)
    setTrimmedNotice(0)
    setMemorySummary('')
    setMemoryFacts([])
  }, [])

  const newSession = () => {
    persistSession()
    resetWorkspace()
    setSessionId(createSession(activeModel).id)
    setSessionsOpen(false)
    notify('Nuova sessione creata')
  }

  const openSession = (session: ChatSession) => {
    persistSession()
    resetWorkspace()
    setSessionId(session.id)
    setMessages(session.messages)
    setFiles(session.files)
    setImages(session.images ?? [])
    setMemorySummary(session.summary)
    setMemoryFacts(session.facts)
    if (session.model) setActiveModel(session.model)
    setSessionsOpen(false)
    notify(`Sessione "${session.title}" aperta`)
  }

  const deleteSession = (id: string) => {
    const updated = sessionsRef.current.filter((session) => session.id !== id)
    sessionsRef.current = updated
    setSessions(updated)
    void deleteSessionRecord(id)
    if (id === sessionId) {
      const next = updated[0]
      resetWorkspace()
      if (next) {
        setSessionId(next.id)
        setMessages(next.messages)
        setFiles(next.files)
        setImages(next.images ?? [])
        setMemorySummary(next.summary)
        setMemoryFacts(next.facts)
        if (next.model) setActiveModel(next.model)
      } else {
        setSessionId(createSession(activeModel).id)
      }
    }
    notify('Sessione eliminata')
  }

  const renameSession = (id: string, title: string) => {
    const target = sessionsRef.current.find((session) => session.id === id)
    if (!target) return
    const renamed = { ...target, title, updatedAt: Date.now() }
    const updated = sessionsRef.current.map((session) => (session.id === id ? renamed : session))
    sessionsRef.current = updated
    setSessions(updated)
    void saveSession(renamed)
  }

  const updateSessionTags = (id: string, tags: string[]) => {
    const target = sessionsRef.current.find((session) => session.id === id)
    if (!target) return
    const renamed = { ...target, tags, updatedAt: Date.now() }
    const updated = sessionsRef.current.map((session) => (session.id === id ? renamed : session))
    sessionsRef.current = updated
    setSessions(updated)
    void saveSession(renamed)
  }

  const handleImportSession = async (file: File) => {
    try {
      const imported = await importSessions(file)
      const byId = new Map(sessionsRef.current.map((s) => [s.id, s]))
      for (const session of imported) byId.set(session.id, session)
      const updated = Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 50)
      sessionsRef.current = updated
      setSessions(updated)
      for (const session of imported) void saveSession(session)
      openSession(imported[0])
      notify(imported.length > 1 ? `${imported.length} sessioni importate` : 'Sessione importata')
    } catch (caught) {
      setError((caught as Error).message || 'Importazione non riuscita.')
    }
  }

  const send = useCallback(
    async (text: string, existingUser?: ChatMessage) => {
      if (streamingRef.current || !text.trim()) return
      const userMessage: ChatMessage =
        existingUser ??
        {
          id: uid(),
          role: 'user',
          content: text.trim(),
          time: timestamp(),
          files: files.map((file) => file.name),
          images: images.map((image) => image.name),
          imageData: images.map((image) => image.base64),
        }

      const userIndex = existingUser ? messages.findIndex((message) => message.id === existingUser.id) : -1
      const base = existingUser
        ? userIndex >= 0
          ? messages.slice(0, userIndex)
          : messages.filter((message) => message.id !== existingUser.id)
        : messages
      const history = [...base, userMessage]
      setError(null)
      if (!existingUser) {
        setMessages(history)
        playSound('send')
      } else {
        setMessages(base)
      }

      const controller = new AbortController()
      streamAbort.current = controller
      streamingRef.current = true
      setStreaming(true)
      const assistantId = uid()
      const assistant: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        time: timestamp(),
        model: activeModel,
        sources: [],
      }
      setMessages((current) => [...current, assistant])

      try {
        const retrieved = contextIndex ? await retrieve(contextIndex, text, 6, controller.signal) : []
        const reference = contextIndex ? formatRetrieved(retrieved) : ''
        if (contextIndex && !contextIndex.vectors) setRagMode('lessicale')

        const sources: SourceRef[] = retrieved.slice(0, 4).map((chunk) => ({
          label: sourceLabel(chunk.text)
            ? `${chunk.file} · ${sourceLabel(chunk.text)}`
            : chunk.file,
          text: chunk.text,
          file: chunk.file,
          page: sourcePage(chunk.text),
        }))

        const memory = [
          memorySummary ? `Riassunto della sessione:\n${memorySummary}` : '',
          memoryFacts.length ? `Fatti da ricordare:\n${memoryFacts.map((fact) => `- ${fact}`).join('\n')}` : '',
        ]
          .filter(Boolean)
          .join('\n\n')

        const deepDirective = settings.deepReasoning
          ? 'Modalità ragionamento profondo: ragiona passo-passo prima di rispondere, verifica i passaggi e la coerenza con il contesto, poi dai una risposta finale chiara e strutturata. Se non sei sicuro, esplicita i dubbi.'
          : ''

        const reserved =
          estimateTokens(settings.systemPrompt) +
          estimateTokens(memory) +
          estimateTokens(deepDirective) +
          estimateTokens(reference) +
          Math.min(1024, settings.numCtx / 4)
        const trimmed = trimHistory(history, settings.numCtx, reserved)
        setTrimmedNotice(trimmed.removed)

        const system = [
          settings.systemPrompt,
          deepDirective,
          memory,
          reference ? `Documento di riferimento (usa [pag. N] quando citi):\n${reference}` : '',
        ]
          .filter(Boolean)
          .join('\n\n')

        const outgoing = trimmed.history.map((message) => ({
          role: message.role as 'user' | 'assistant',
          content: message.content,
          images: message.imageData ?? [],
        }))

        setSnapshot({
          system,
          reference,
          messages: outgoing.map((message) => ({
            role: message.role,
            content: message.content,
            images: message.images.length,
          })),
          trimmed: trimmed.removed,
          estimatedTokens:
            estimateTokens(system) + outgoing.reduce((sum, message) => sum + estimateTokens(message.content), 0),
          deepReasoning: settings.deepReasoning,
        })

        const started = performance.now()
        const result = await streamChat({
          model: activeModel,
          system,
          messages: outgoing,
          think: settings.deepReasoning,
          options: {
            temperature: settings.deepReasoning ? Math.min(settings.temperature, 0.4) : settings.temperature,
            num_ctx: settings.numCtx,
            keep_alive: settings.keepAlive,
          },
          signal: controller.signal,
          onStatus: (status) => setError(status),
          onContent: (content) => {
            setError(null)
            setMessages((current) =>
              current.map((message) => (message.id === assistantId ? { ...message, content } : message)),
            )
          },
        })

        setMessages((current) =>
          current.map((message) =>
            message.id === assistantId
              ? {
                  ...message,
                  content: result.content,
                  stats: result.stats ?? undefined,
                  sources,
                  latencyMs: Math.round(performance.now() - started),
                }
              : message,
          ),
        )
        playSound('reply')
        speak(result.content, speakEnabled)
      } catch (caught) {
        const failure = caught as Error
        if (failure.name === 'AbortError') {
          setError('Generazione interrotta.')
        } else {
          setError(failure.message || 'Errore durante la generazione.')
          playSound('error')
        }
        setMessages((current) => current.filter((message) => message.id !== assistantId))
      } finally {
        if (streamAbort.current === controller) {
          streamAbort.current = null
          streamingRef.current = false
          setStreaming(false)
          setStatus(null)
          const next = pendingQueue.current.shift()
          if (next) window.setTimeout(() => void send(next), 0)
        }
      }
    },
    [
      activeModel,
      contextIndex,
      files,
      images,
      memoryFacts,
      memorySummary,
      messages,
      settings,
      speakEnabled,
    ],
  )

  const stop = () => {
    pendingQueue.current = []
    streamAbort.current?.abort()
  }

  const editMessage = (message: ChatMessage) => {
    const index = messages.findIndex((item) => item.id === message.id)
    if (index < 0) return
    stop()
    setMessages(messages.slice(0, index))
    setDraft(message.content)
    document.getElementById('message-input')?.focus()
  }

  const regenerate = () => {
    const lastUser = [...messages].reverse().find((message) => message.role === 'user')
    if (!lastUser || streaming) return
    void send(lastUser.content, lastUser)
  }

  const addFile = async (file: File) => {
    try {
      const extracted = await extractFile(file)
      setFiles((current) => [
        ...current.filter((item) => item.name !== extracted.name),
        extracted,
      ])
      notify(`Allegato ${extracted.name}`)
    } catch (caught) {
      setError((caught as Error).message || 'Impossibile leggere il file.')
    }
  }

  const addImage = (image: ContextImage) => {
    setImages((current) => [...current.filter((item) => item.name !== image.name), image])
    notify(`Immagine ${image.name} allegata`)
  }

  const selectModel = async (name: string): Promise<boolean> => {
    if (models.some((model) => model.name === name)) {
      setActiveModel(name)
      notify(`Modello ${name} attivo`)
      return true
    }

    pullAbort.current?.abort()
    const controller = new AbortController()
    pullAbort.current = controller
    setProgress({ model: name, status: 'Avvio download…', percent: null })
    try {
      await pullModel(
        name,
        (update) => setProgress({ ...update, model: name }),
        controller.signal,
      )
      const updated = await listModels()
      setModels(updated)
      setActiveModel(name)
      setProgress(null)
      notify(`${name} installato`)
      return true
    } catch (caught) {
      const failure = caught as Error
      if (failure.name !== 'AbortError') {
        setError(failure.message || 'Download non riuscito.')
        setProgress(null)
      }
      return false
    } finally {
      if (pullAbort.current === controller) pullAbort.current = null
    }
  }

  const cancelDownload = () => {
    pullAbort.current?.abort()
    setProgress(null)
  }

  const removeModel = async (name: string) => {
    try {
      await deleteModel(name)
      const updated = models.filter((model) => model.name !== name)
      setModels(updated)
      if (activeModel === name && updated[0]) setActiveModel(updated[0].name)
      notify(`${name} rimosso`)
    } catch (caught) {
      setError((caught as Error).message || 'Rimozione non riuscita.')
    }
  }

  const measure = async () => {
    if (runningBenchmark) return
    setRunningBenchmark(activeModel)
    try {
      const result = await runBenchmark(activeModel)
      setBenchmarks((current) => [result, ...current.filter((item) => item.model !== result.model)])
      notify(`${result.tokensPerSecond} tok/s misurati`)
    } catch (caught) {
      setError((caught as Error).message || 'Benchmark non riuscito.')
    } finally {
      setRunningBenchmark(null)
    }
  }

  const handleSingleArtifact = (artifact: Artifact) => {
    setArtifacts({ items: [artifact], index: 0 })
  }

  const insertComparison = (content: string, model: string) => {
    setMessages((current) => [
      ...current,
      {
        id: uid(),
        role: 'assistant',
        content,
        time: timestamp(),
        model,
        sources: [],
      },
    ])
    setCompareOpen(false)
    notify('Risposta aggiunta alla chat')
  }

  const handleArtifact = (artifact: Artifact, index: number) => {
    const source = [...messages].reverse().find((message) => message.role === 'assistant' && message.content)
    const items = source ? parseArtifacts(source.content) : [artifact]
    setArtifacts({ items: items.length ? items : [artifact], index })
  }

  const handleSource = (source: SourceRef) => {
    const file = files.find((item) => item.name === source.file && item.source)
    if (file?.source && source.page) {
      setArtifacts({
        items: [{ kind: 'pdf', content: source.text, file: file.name, page: source.page }],
        index: 0,
      })
      return
    }
    setArtifacts({ items: [{ kind: 'source', content: source.text }], index: 0 })
  }

  const handleSlashAction = (action: 'studio' | 'quiz' | 'open' | 'clear') => {
    if (action !== 'clear' && !files.length) {
      notify('Allega prima un documento')
      return
    }
    if (action === 'studio') setStudyOpen(true)
    if (action === 'quiz') setQuizOpen(true)
    if (action === 'open') setOpenQuestionsOpen(true)
    if (action === 'clear') resetWorkspace()
  }

  const profile = useMemo(() => detectMachine(), [])
  const commands = useMemo(() => [...presetCommands(presets), ...SLASH_COMMANDS], [presets])
  const activeTitle = sessions.find((session) => session.id === sessionId)?.title ?? 'Nuova chat'
  const installed = useMemo(() => new Set(models.map((model) => model.name)), [models])
  const recommendation = useMemo(() => recommendedModel(profile), [profile])
  const benchmarkBest = useMemo(
    () => recommendedFromBenchmark(benchmarks, installed),
    [benchmarks, installed],
  )
  const contextTokens = snapshot?.estimatedTokens ?? 0
  const contextUsage = settings.numCtx ? (contextTokens / settings.numCtx) * 100 : 0

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">L</div>
          <div>
            <strong>L.U.N.A.</strong>
            <span>Assistente di studio locale</span>
          </div>
        </div>

        <ModelPicker
          models={models}
          activeModel={activeModel}
          recommendation={recommendation}
          benchmarkBest={benchmarkBest}
          progress={progress}
          onSelect={selectModel}
          onCancel={cancelDownload}
          onOpenManager={() => setManagerOpen(true)}
          onOpenBenchmark={() => setBenchmarkOpen(true)}
        />

        <div className="topbar-status">
          <button type="button" className="ghost-button" onClick={() => setSessionsOpen(true)}>Sessioni</button>
          <button type="button" className="ghost-button" onClick={() => setShowIntro(true)}>Intro</button>
          <button type="button" className={`ghost-button${speakEnabled ? ' ghost-button--active' : ''}`} onClick={() => setSpeakEnabled((current) => !current)}>
            Voce: {speakEnabled ? 'on' : 'off'}
          </button>
          <span className={`status-dot ${online ? 'status-dot--live' : ''}`} />
          <span className="muted">{online ? 'ONLINE' : 'OFFLINE'}</span>
          <span className="tag tag--machine">{profile.summary}</span>
        </div>
      </header>

      <main className="workspace">
        <aside className="side-rail">
          <button type="button" className="rail-button" title="Sessioni" onClick={() => setSessionsOpen(true)}>S</button>
          <button type="button" className="rail-button" title="Confronta modelli" onClick={() => setCompareOpen(true)}>C</button>
          <button type="button" className="rail-button" title="Benchmark" onClick={() => setBenchmarkOpen(true)}>B</button>
          <button type="button" className="rail-button" title="Gestione modelli" onClick={() => setManagerOpen(true)}>M</button>
          <button type="button" className="rail-button" title="Impostazioni" onClick={() => setSettingsOpen(true)}>⚙</button>
          <div className="rail-spacer" />
          <div className="rail-status">
            <span>{models.length} modelli</span>
          </div>
        </aside>

        <Chat
          commands={commands}
          sessionTitle={activeTitle}
          messages={messages}
          draft={draft}
          onDraft={setDraft}
          files={files}
          images={images}
          model={activeModel}
          settings={settings}
          streaming={streaming}
          error={error}
          status={status}
          ragMode={ragMode}
          trimmedNotice={trimmedNotice}
          contextUsage={contextUsage}
          speakEnabled={speakEnabled}
          online={online}
          deepReasoning={settings.deepReasoning}
          onToggleDeepReasoning={() => setSettings((current) => ({ ...current, deepReasoning: !current.deepReasoning }))}
          onSpeakToggle={() => {
            setSpeakEnabled((current) => {
              if (current) stopSpeaking()
              return !current
            })
          }}
          onSend={(text) => {
            if (streaming) {
              pendingQueue.current.push(text)
              setStatus(`In coda (${pendingQueue.current.length})…`)
              return
            }
            void send(text)
          }}
          onStop={stop}
          onFile={(file) => void addFile(file)}
          onImage={addImage}
          onRemoveFile={(name) => setFiles((current) => current.filter((file) => file.name !== name))}
          onRemoveImage={(name) => setImages((current) => current.filter((image) => image.name !== name))}
          onEdit={editMessage}
          onRegenerate={regenerate}
          onArtifact={handleArtifact}
          onSource={handleSource}
          onStudy={() => setStudyOpen(true)}
          onQuiz={() => setQuizOpen(true)}
          onOpenQuestions={() => setOpenQuestionsOpen(true)}
          onMemory={() => setMemoryOpen(true)}
          onInspector={() => setInspectorOpen(true)}
          onSettings={() => setSettingsOpen(true)}
          onClear={() => handleSlashAction('clear')}
          onSlashAction={handleSlashAction}
        />

        {artifacts && (
          <Artifacts
            artifacts={artifacts.items}
            initialIndex={artifacts.index}
            files={files}
            onClose={() => setArtifacts(null)}
          />
        )}
      </main>

      {showIntro && (
        <Intro
          onDone={() => {
            setShowIntro(false)
            playSound('boot')
          }}
        />
      )}

      {settingsOpen && (
        <Settings
          settings={settings}
          onChange={setSettings}
          presets={presets}
          onPresetsChange={setPresets}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {memoryOpen && (
        <Memory
          messages={messages}
          model={activeModel}
          settings={settings}
          summary={memorySummary}
          facts={memoryFacts}
          onChange={(summary, facts) => {
            setMemorySummary(summary)
            setMemoryFacts(facts)
            notify('Memoria aggiornata')
          }}
          onClose={() => setMemoryOpen(false)}
        />
      )}
      {studyOpen && files.length > 0 && (
        <Study files={files} model={activeModel} settings={settings} onClose={() => setStudyOpen(false)} />
      )}
      {quizOpen && files.length > 0 && (
        <Quiz files={files} model={activeModel} settings={settings} onClose={() => setQuizOpen(false)} />
      )}
      {openQuestionsOpen && files.length > 0 && (
        <OpenQuestions
          files={files}
          model={activeModel}
          settings={settings}
          onClose={() => setOpenQuestionsOpen(false)}
        />
      )}
      {inspectorOpen && (
        <Inspector
          snapshot={snapshot}
          onExport={(format) => downloadMetrics(messages, benchmarks, format)}
          onClose={() => setInspectorOpen(false)}
        />
      )}
      {benchmarkOpen && (
        <Benchmark
          results={benchmarks}
          running={runningBenchmark}
          onRun={() => void measure()}
          onClear={() => setBenchmarks([])}
          onClose={() => setBenchmarkOpen(false)}
        />
      )}
      {managerOpen && (
        <ModelManager
          models={models}
          activeModel={activeModel}
          onDelete={(name) => void removeModel(name)}
          onClose={() => setManagerOpen(false)}
        />
      )}

      {compareOpen && (
        <Compare
          models={models}
          activeModel={activeModel}
          settings={settings}
          files={files}
          contextIndex={contextIndex}
          onInsert={insertComparison}
          onArtifact={handleSingleArtifact}
          onClose={() => setCompareOpen(false)}
        />
      )}

      {sessionsOpen && (
        <Sessions
          sessions={sessions}
          activeId={sessionId}
          onSelect={openSession}
          onNew={newSession}
          onDelete={deleteSession}
          onRename={renameSession}
          onUpdateTags={updateSessionTags}
          onExport={(session, format) => {
            void exportSession(session, format).catch((caught) =>
              setError((caught as Error).message || 'Esportazione non riuscita.'),
            )
          }}
          onExportAll={() => {
            void exportSessions(sessions).catch((caught) =>
              setError((caught as Error).message || 'Esportazione non riuscita.'),
            )
          }}
          onImport={(file) => void handleImportSession(file)}
          onClose={() => setSessionsOpen(false)}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
