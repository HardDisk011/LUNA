import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { HelpCircle, LayoutGrid, Volume2, VolumeX } from 'lucide-react'

import { Artifacts } from './components/Artifacts'
import { Benchmark } from './components/Benchmark'
import { Chat } from './components/Chat'
import { CommandPalette, type PaletteAction } from './components/CommandPalette'
import { Compare } from './components/Compare'
import { GlobalSearch } from './components/GlobalSearch'
import { Inspector } from './components/Inspector'
import { Intro } from './components/Intro'
import { Memory } from './components/Memory'
import { ModelManager } from './components/ModelManager'
import { ModelPicker } from './components/ModelPicker'
import { Notes } from './components/Notes'
import { OpenQuestions } from './components/OpenQuestions'
import { Quiz } from './components/Quiz'
import { Review } from './components/Review'
import { Sessions } from './components/Sessions'
import { Settings } from './components/Settings'
import { SideRail, type RailSection } from './components/SideRail'
import { MobileNav } from './components/MobileNav'
import { Study } from './components/Study'
import { Verify } from './components/Verify'
import { runBenchmark } from './lib/benchmark'
import { SLASH_COMMANDS } from './lib/commands'
import { trimHistory, estimateTokens } from './lib/context'
import { extractFile, ocrDataUrl } from './lib/files'
import { detectMachine, recommendedFromBenchmark, recommendedModel } from './lib/hardware'
import { I18nContext, makeI18n } from './lib/i18n'
import { downloadMetrics } from './lib/metrics'
import { loadNotes, saveNotes, type Note } from './lib/notes'
import { parseArtifacts } from './lib/markdown'
import {
  DEFAULT_MODEL,
  checkOllama,
  deleteModel,
  listModels,
  pullModel,
  type OllamaModel,
  type PullProgress,
} from './lib/ollama'
import { isRemoteProvider, streamAI } from './lib/ai'
import { buildContextIndex, formatRetrieved, retrieve, sourceLabel, sourcePage } from './lib/rag'
import { checkSelfhosted, listSelfhostedModels, normalizeSelfhostedHost } from './lib/selfhosted'
import { loadSettings, saveSettings, type ChatSettings } from './lib/settings'
import { syncTarget, syncWorkspace } from './lib/sync'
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
import { isNativeMobile, isSelfhostedEdition } from './lib/platform'
import { playSound } from './lib/sound'
import { speak, stopSpeaking } from './lib/speech'
import { addCards, dueCards, loadCards, saveCards, type SRSCard } from './lib/srs'
import { buildToolContext, collectToolRuns, type ToolRun } from './lib/tools'
import { verifyCitations } from './lib/verify'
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
  const [showIntro, setShowIntro] = useState(() => localStorage.getItem('luna-intro-seen') !== '1')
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
  const [notes, setNotes] = useState<Note[]>(() => loadNotes())
  const [cards, setCards] = useState<SRSCard[]>(() => loadCards())
  const [verifyMessage, setVerifyMessage] = useState<ChatMessage | null>(null)
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle')
  const [syncRev, setSyncRev] = useState<number | null>(null)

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
  const [reviewOpen, setReviewOpen] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [artifacts, setArtifacts] = useState<{ items: Artifact[]; index: number } | null>(null)

  const streamAbort = useRef<AbortController | null>(null)
  const pullAbort = useRef<AbortController | null>(null)
  const indexAbort = useRef<AbortController | null>(null)
  const sessionsRef = useRef(sessions)
  const settingsRef = useRef(settings)
  const syncBusy = useRef(false)
  const lastSyncedRev = useRef<number | null>(null)
  const resetWorkspaceRef = useRef<() => void>(() => {})

  useEffect(() => {
    sessionsRef.current = sessions
  }, [sessions])

  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

  useEffect(() => {
    let alive = true
    const refresh = async () => {
      if (!alive || document.visibilityState === 'hidden') return
      if (settings.provider === 'selfhosted') {
        try {
          const status = Boolean(settings.selfhostedHost.trim()) && (await checkSelfhosted(settings))
          if (!alive) return
          setOnline(status)
          if (status) {
            const found = await listSelfhostedModels(settings)
            if (!alive) return
            setModels(found)
            if (found.length && !found.some((model) => model.name === activeModel)) {
              setActiveModel(settings.selfhostedModel || found[0].name)
            }
          } else {
            setModels([])
          }
        } catch {
          if (!alive) return
          setOnline(false)
          setModels([])
        }
        return
      }
      if (settings.provider === 'byok') {
        setOnline(Boolean(settings.byokApiKey.trim() && settings.byokBaseUrl.trim()))
        setModels([])
        return
      }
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
    document.addEventListener('visibilitychange', refresh)
    return () => {
      alive = false
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [
    activeModel, settings.provider, settings.byokApiKey, settings.byokBaseUrl,
    settings.selfhostedHost, settings.selfhostedModel, settings.selfhostedToken,
  ])

  useEffect(() => saveSettings(settings), [settings])
  useEffect(() => localStorage.setItem('luna-model', activeModel), [activeModel])
  useEffect(() => localStorage.setItem('luna-speak', speakEnabled ? 'on' : 'off'), [speakEnabled])
  useEffect(() => localStorage.setItem(BENCH_KEY, JSON.stringify(benchmarks)), [benchmarks])
  useEffect(() => savePresets(presets), [presets])
  useEffect(() => saveNotes(notes), [notes])
  useEffect(() => saveCards(cards), [cards])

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

  const activeSyncTarget = useMemo(
    () => syncTarget(settings),
    [settings.provider, settings.selfhostedHost, settings.selfhostedToken],
  )

  const applySyncedWorkspace = useCallback(() => {
    void Promise.all([loadSessions(), Promise.resolve(loadNotes()), Promise.resolve(loadCards())]).then(
      ([found, foundNotes, foundCards]) => {
        sessionsRef.current = found
        setSessions(found)
        setNotes(foundNotes)
        setCards(foundCards)
        const active = found.find((session) => session.id === sessionId) ?? found[0]
        if (active) {
          if (active.id !== sessionId) {
            resetWorkspaceRef.current()
            setSessionId(active.id)
          }
          setMessages(active.messages)
          setFiles(active.files)
          setImages(active.images ?? [])
          setMemorySummary(active.summary)
          setMemoryFacts(active.facts)
          if (active.model) setActiveModel(active.model)
        } else {
          resetWorkspaceRef.current()
          setSessionId(createSession(activeModel).id)
        }
      },
    )
  }, [activeModel, sessionId])

  const runSync = useCallback(async () => {
    if (streamingRef.current || syncBusy.current || !syncTarget(settingsRef.current)) return
    syncBusy.current = true
    setSyncState('syncing')
    try {
      persistSession()
      const result = await syncWorkspace(settingsRef.current)
      if (result.ok) {
        setSyncState('synced')
        setSyncRev(result.rev)
        if (result.rev !== lastSyncedRev.current || result.pushed > 0 || result.pulled > 0) {
          lastSyncedRev.current = result.rev
          applySyncedWorkspace()
        }
      } else {
        setSyncState('error')
      }
    } finally {
      syncBusy.current = false
    }
  }, [applySyncedWorkspace, persistSession])

  const runSyncRef = useRef(runSync)
  useEffect(() => {
    runSyncRef.current = runSync
  }, [runSync])

  useEffect(() => {
    if (!activeSyncTarget || !hydrated) return
    lastSyncedRev.current = null
    void runSyncRef.current()
    const timer = window.setInterval(() => void runSyncRef.current(), 12000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void runSyncRef.current()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [activeSyncTarget, hydrated])

  useEffect(() => {
    if (!activeSyncTarget || !hydrated || streaming) return
    const handle = window.setTimeout(() => void runSyncRef.current(), 2500)
    return () => window.clearTimeout(handle)
  }, [activeSyncTarget, hydrated, streaming, sessions, notes, cards])

  useEffect(() => {
    const root = document.documentElement.dataset
    root.accent = settings.accent
    root.scale = settings.uiScale
    root.contrast = settings.highContrast ? 'high' : 'normal'
    root.motion = settings.reduceMotion ? 'reduced' : 'full'
    document.documentElement.lang = settings.language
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
    let embedConfig: { baseUrl: string; apiKey?: string } | undefined
    try {
      embedConfig = settings.provider === 'selfhosted'
        ? { baseUrl: normalizeSelfhostedHost(settings.selfhostedHost), apiKey: settings.selfhostedToken }
        : settings.provider === 'byok'
          ? { baseUrl: settings.byokBaseUrl, apiKey: settings.byokApiKey }
          : undefined
    } catch {
      embedConfig = undefined
    }
    void buildContextIndex(files, controller.signal, embedConfig)
      .then((index) => {
        if (indexAbort.current !== controller) return
        setContextIndex(index)
        setRagMode(index.mode)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [files, settings.provider, settings.selfhostedHost, settings.selfhostedToken, settings.byokBaseUrl, settings.byokApiKey])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((current) => !current)
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        setSearchOpen(true)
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

  const closeAllOverlays = useCallback(() => {
    setSettingsOpen(false)
    setSessionsOpen(false)
    setCompareOpen(false)
    setMemoryOpen(false)
    setStudyOpen(false)
    setQuizOpen(false)
    setOpenQuestionsOpen(false)
    setInspectorOpen(false)
    setBenchmarkOpen(false)
    setManagerOpen(false)
    setReviewOpen(false)
    setNotesOpen(false)
    setSearchOpen(false)
    setPaletteOpen(false)
    setArtifacts(null)
    setVerifyMessage(null)
  }, [])

  const hasOverlay =
    settingsOpen || sessionsOpen || compareOpen || memoryOpen || studyOpen || quizOpen ||
    openQuestionsOpen || inspectorOpen || benchmarkOpen || managerOpen || reviewOpen ||
    notesOpen || searchOpen || paletteOpen || Boolean(artifacts) || Boolean(verifyMessage)

  useEffect(() => {
    if (!isNativeMobile()) return
    let lastBack = 0
    let listener: { remove: () => Promise<void> } | undefined
    void CapacitorApp.addListener('backButton', ({ canGoBack }) => {
      if (paletteOpen) setPaletteOpen(false)
      else if (artifacts) setArtifacts(null)
      else if (verifyMessage) setVerifyMessage(null)
      else if (settingsOpen) setSettingsOpen(false)
      else if (sessionsOpen) setSessionsOpen(false)
      else if (notesOpen) setNotesOpen(false)
      else if (reviewOpen) setReviewOpen(false)
      else if (searchOpen) setSearchOpen(false)
      else if (compareOpen) setCompareOpen(false)
      else if (benchmarkOpen) setBenchmarkOpen(false)
      else if (managerOpen) setManagerOpen(false)
      else if (memoryOpen) setMemoryOpen(false)
      else if (inspectorOpen) setInspectorOpen(false)
      else if (studyOpen) setStudyOpen(false)
      else if (quizOpen) setQuizOpen(false)
      else if (openQuestionsOpen) setOpenQuestionsOpen(false)
      else if (canGoBack) window.history.back()
      else if (!showIntro) {
        const now = Date.now()
        if (now - lastBack < 2000) void CapacitorApp.exitApp()
        else {
          lastBack = now
          notify(i18n.t('app.exitConfirm'))
        }
      }
    }).then((handle) => {
      listener = handle
    })
    return () => {
      void listener?.remove()
    }
  }, [
    artifacts, benchmarkOpen, compareOpen, inspectorOpen, managerOpen, memoryOpen,
    notesOpen, notify, openQuestionsOpen, paletteOpen, quizOpen, reviewOpen,
    searchOpen, sessionsOpen, settingsOpen, showIntro, studyOpen, verifyMessage,
  ])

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

  useEffect(() => {
    resetWorkspaceRef.current = resetWorkspace
  }, [resetWorkspace])

  const newSession = () => {
    persistSession()
    resetWorkspace()
    setSessionId(createSession(activeModel).id)
    setSessionsOpen(false)
    notify(i18n.t('chat.sessionCreated'))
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
    notify(i18n.t('chat.sessionOpened', { title: session.title }))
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
    notify(i18n.t('chat.sessionDeleted'))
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
      notify(imported.length > 1 ? i18n.t('chat.sessionsImported', { count: imported.length }) : i18n.t('chat.sessionImported'))
    } catch (caught) {
      setError((caught as Error).message || i18n.t('chat.importFailed'))
    }
  }

  const send = useCallback(
    async (text: string, existingUser?: ChatMessage, modelOverride?: string) => {
      if (streamingRef.current || !text.trim()) return
      const model = settings.provider === 'selfhosted'
        ? modelOverride || settings.selfhostedModel || activeModel
        : modelOverride ?? activeModel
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
        model,
        sources: [],
      }
      setMessages((current) => [...current, assistant])

      try {
        let embedConfig: { baseUrl: string; apiKey?: string } | undefined
        try {
          embedConfig = settings.provider === 'selfhosted'
            ? { baseUrl: normalizeSelfhostedHost(settings.selfhostedHost), apiKey: settings.selfhostedToken }
            : settings.provider === 'byok'
              ? { baseUrl: settings.byokBaseUrl, apiKey: settings.byokApiKey }
              : undefined
        } catch {
          embedConfig = undefined
        }
        const retrieved = contextIndex ? await retrieve(contextIndex, text, 6, controller.signal, embedConfig) : []
        const reference = contextIndex ? formatRetrieved(retrieved) : ''
        if (contextIndex && !contextIndex.vectors) setRagMode('lessicale')

        const sources: SourceRef[] = retrieved.slice(0, 4).map((chunk) => ({
          label: sourceLabel(chunk.text)
            ? `${chunk.file} · ${sourceLabel(chunk.text)}`
            : chunk.file,
          text: chunk.text,
          file: chunk.file,
          page: sourcePage(chunk.text) ?? undefined,
        }))

        const memory = [
          memorySummary ? `Riassunto della sessione:\n${memorySummary}` : '',
          memoryFacts.length ? `Fatti da ricordare:\n${memoryFacts.map((fact) => `- ${fact}`).join('\n')}` : '',
        ]
          .filter(Boolean)
          .join('\n\n')

        const ocrText = images
          .map((image) => image.text)
          .filter((text): text is string => Boolean(text))
          .join('\n\n')

        const deepDirective = settings.deepReasoning
          ? i18n.t('app.deepModeToast', { state: i18n.t('app.on') })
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
          ocrText ? `Testo estratto dalle immagini allegate:\n${ocrText}` : '',
          reference ? `Documento di riferimento (usa [pag. N] quando citi):\n${reference}` : '',
        ]
          .filter(Boolean)
          .join('\n\n')

        const outgoing = trimmed.history.map((message) => ({
          role: message.role as 'user' | 'assistant',
          content: message.content,
          images: message.imageData ?? [],
        }))

        let toolRuns: ToolRun[] = []
        if (settings.toolsEnabled && !isRemoteProvider(settings)) {
          try {
            toolRuns = await collectToolRuns(text, {
              model,
              system,
              history: outgoing,
              settings,
              signal: controller.signal,
              onStatus: (message) => setStatus(message),
            })
          } catch {
            toolRuns = []
          }
          if (toolRuns.length) {
            setMessages((current) =>
              current.map((message) => (message.id === assistantId ? { ...message, toolRuns } : message)),
            )
            setStatus(null)
          }
        }
        const fullSystem = [system, buildToolContext(toolRuns)].filter(Boolean).join('\n\n')

        setSnapshot({
          system: fullSystem,
          reference,
          messages: outgoing.map((message) => ({
            role: message.role,
            content: message.content,
            images: message.images.length,
          })),
          trimmed: trimmed.removed,
          estimatedTokens:
            estimateTokens(fullSystem) + outgoing.reduce((sum, message) => sum + estimateTokens(message.content), 0),
          deepReasoning: settings.deepReasoning,
        })

        const started = performance.now()
        const chatRequest = {
          model,
          system: fullSystem,
          messages: outgoing,
          think: settings.deepReasoning,
          options: {
            temperature: settings.deepReasoning ? Math.min(settings.temperature, 0.4) : settings.temperature,
            num_ctx: settings.numCtx,
            keep_alive: settings.keepAlive,
          },
          signal: controller.signal,
          onStatus: (status: string) => setError(status),
          onContent: (content: string) => {
            setError(null)
            setMessages((current) =>
              current.map((message) => (message.id === assistantId ? { ...message, content } : message)),
            )
          },
          onThinking: (thinking: string) => {
            setError(null)
            setMessages((current) =>
              current.map((message) => (message.id === assistantId ? { ...message, thinking } : message)),
            )
          },
        }
        const result = await streamAI(settings, chatRequest, model)

        const citationCheck = verifyCitations(result.content, sources)
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantId
              ? {
                  ...message,
                  content: result.content,
                  stats: result.stats ?? undefined,
                  sources,
                  thinking: result.thinking || message.thinking,
                  toolRuns: toolRuns.length ? toolRuns : message.toolRuns,
                  citationCheck,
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
          setError(i18n.t('chat.generationStopped'))
        } else {
          const code = (failure as Error & { code?: string }).code || failure.message
          const msg = code === 'error.byokUnreachable' ? i18n.t('error.byokUnreachable')
            : code === 'error.selfhostedUnreachable' ? i18n.t('error.selfhostedUnreachable')
            : code === 'error.streamingUnavailable' ? i18n.t('error.streamingUnavailable')
            : code === 'error.serverPrefix' || code === 'error.providerPrefix'
              ? (() => { const [, status, detail] = failure.message.split('|'); const p = i18n.t(code); return `${p} (${status})${detail ? `: ${detail}` : ''}` })()
              : (failure.message || i18n.t('chat.generationError'))
          setError(msg)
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
    if (!isNativeMobile()) document.getElementById('message-input')?.focus()
  }

  const regenerate = () => {
    const lastUser = [...messages].reverse().find((message) => message.role === 'user')
    if (!lastUser || streaming) return
    void send(lastUser.content, lastUser)
  }

  const regenerateWith = (model: string) => {
    const lastUser = [...messages].reverse().find((message) => message.role === 'user')
    if (!lastUser || streaming) return
    void send(lastUser.content, lastUser, model)
  }

  const addToReview = (items: { domanda: string; risposta: string }[]) => {
    const deck = sessionsRef.current.find((session) => session.id === sessionId)?.title ?? 'Studio'
    const result = addCards(
      cards,
      items.map((item) => ({ front: item.domanda, back: item.risposta })),
      deck,
      sessionId,
    )
    setCards(result.cards)
    notify(i18n.t('chat.reviewCount', { count: result.added }))
  }

  const openSessionById = (id: string) => {
    const target = sessionsRef.current.find((session) => session.id === id)
    setSearchOpen(false)
    if (target) openSession(target)
  }

  const addFile = async (file: File) => {
    try {
      const extracted = await extractFile(file)
      setFiles((current) => [
        ...current.filter((item) => item.name !== extracted.name),
        extracted,
      ])
      notify(i18n.t('chat.fileAttached', { name: extracted.name }))
    } catch (caught) {
      setError((caught as Error).message || i18n.t('chat.fileReadError'))
    }
  }

  const addImage = async (image: ContextImage) => {
    let next = image
    if (settings.ocrImages) {
      notify(i18n.t('chat.ocrRunning', { name: image.name }))
      try {
        const text = await ocrDataUrl(`data:image/jpeg;base64,${image.base64}`)
        if (text) next = { ...image, text: text.slice(0, 6000) }
      } catch {
        notify(i18n.t('chat.ocrUnavailable', { name: image.name }))
      }
    }
    setImages((current) => [...current.filter((item) => item.name !== image.name), next])
    notify(next.text ? i18n.t('chat.imageAttached', { name: image.name }) : i18n.t('chat.imageAttachedPlain', { name: image.name }))
  }

  const selectModel = async (name: string): Promise<boolean> => {
    if (models.some((model) => model.name === name)) {
      setActiveModel(name)
      notify(i18n.t('chat.modelActive', { name }))
      return true
    }

    pullAbort.current?.abort()
    const controller = new AbortController()
    pullAbort.current = controller
    setProgress({ model: name, status: i18n.t('chat.startingDownload'), percent: null })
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
      notify(i18n.t('chat.modelInstalled', { name }))
      return true
    } catch (caught) {
      const failure = caught as Error
      if (failure.name !== 'AbortError') {
        setError(failure.message || i18n.t('chat.downloadFailed'))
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
      notify(i18n.t('chat.modelRemoved', { name }))
    } catch (caught) {
      setError((caught as Error).message || i18n.t('chat.removeFailed'))
    }
  }

  const measure = async () => {
    if (runningBenchmark) return
    setRunningBenchmark(activeModel)
    try {
      const result = await runBenchmark(activeModel)
      setBenchmarks((current) => [result, ...current.filter((item) => item.model !== result.model)])
      notify(i18n.t('chat.benchmarkResult', { value: result.tokensPerSecond }))
    } catch (caught) {
      setError((caught as Error).message || i18n.t('chat.benchmarkFailed'))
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
    notify(i18n.t('chat.answerAdded'))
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
      notify(i18n.t('chat.needDocument'))
      return
    }
    if (action === 'studio') setStudyOpen(true)
    if (action === 'quiz') setQuizOpen(true)
    if (action === 'open') setOpenQuestionsOpen(true)
    if (action === 'clear') resetWorkspace()
  }

  const openRail = (section: RailSection) => {
    if (section === 'sessions') setSessionsOpen(true)
    if (section === 'search') setSearchOpen(true)
    if (section === 'review') setReviewOpen(true)
    if (section === 'notes') setNotesOpen(true)
    if (section === 'compare') setCompareOpen(true)
    if (section === 'benchmark') setBenchmarkOpen(true)
    if (section === 'models') setManagerOpen(true)
    if (section === 'settings') setSettingsOpen(true)
  }

  const railActive: RailSection | undefined = reviewOpen
    ? 'review'
    : notesOpen
      ? 'notes'
      : searchOpen
        ? 'search'
        : sessionsOpen
          ? 'sessions'
          : compareOpen
            ? 'compare'
            : benchmarkOpen
              ? 'benchmark'
              : managerOpen
                ? 'models'
                : settingsOpen
                  ? 'settings'
                  : undefined

  const profile = useMemo(() => detectMachine(), [])
  const commands = useMemo(() => [...presetCommands(presets), ...SLASH_COMMANDS], [presets])
  const i18n = useMemo(() => makeI18n(settings.language), [settings.language])
  const dueCount = useMemo(() => dueCards(cards).length, [cards])
  const paletteActions: PaletteAction[] = [
    {
      id: 'focus',
      label: i18n.t('palette.focusInput'),
      keywords: 'messaggio input focus',
      run: () => {
        if (!isNativeMobile()) document.getElementById('message-input')?.focus()
      },
    },
    { id: 'new', label: i18n.t('palette.newSession'), keywords: 'nuova sessione', run: newSession },
    { id: 'sessions', label: i18n.t('palette.openSessions'), run: () => setSessionsOpen(true) },
    { id: 'settings', label: i18n.t('palette.openSettings'), run: () => setSettingsOpen(true) },
    { id: 'review', label: i18n.t('palette.openReview'), hint: `${dueCount}`, run: () => setReviewOpen(true) },
    { id: 'notes', label: i18n.t('palette.openNotes'), run: () => setNotesOpen(true) },
    { id: 'search', label: i18n.t('palette.openSearch'), run: () => setSearchOpen(true) },
    { id: 'compare', label: i18n.t('palette.openCompare'), run: () => setCompareOpen(true) },
    { id: 'benchmark', label: i18n.t('rail.benchmark'), run: () => setBenchmarkOpen(true) },
    { id: 'models', label: i18n.t('rail.models'), run: () => setManagerOpen(true) },
    { id: 'memory', label: i18n.t('chat.memory'), run: () => setMemoryOpen(true) },
    { id: 'inspector', label: i18n.t('chat.inspector'), run: () => setInspectorOpen(true) },
    ...(files.length
      ? [
          { id: 'study', label: i18n.t('palette.openStudy'), run: () => setStudyOpen(true) },
          { id: 'quiz', label: i18n.t('palette.openQuiz'), run: () => setQuizOpen(true) },
          { id: 'open', label: i18n.t('chat.open'), run: () => setOpenQuestionsOpen(true) },
        ]
      : []),
    {
      id: 'voice',
      label: i18n.t('palette.toggleVoice'),
      run: () =>
        setSpeakEnabled((current) => {
          if (current) stopSpeaking()
          return !current
        }),
    },
    {
      id: 'deep',
      label: i18n.t('palette.toggleDeep'),
      run: () => setSettings((current) => ({ ...current, deepReasoning: !current.deepReasoning })),
    },
  ]
  const activeTitle = sessions.find((session) => session.id === sessionId)?.title ?? 'Nuova chat'
  const displayModel =
    settings.provider === 'selfhosted'
      ? settings.selfhostedModel || activeModel || 'SELF-HOSTED'
      : settings.provider === 'byok'
        ? settings.byokModel || 'BYOK'
        : activeModel
  const installed = useMemo(() => new Set(models.map((model) => model.name)), [models])
  const recommendation = useMemo(() => recommendedModel(profile), [profile])
  const benchmarkBest = useMemo(
    () => recommendedFromBenchmark(benchmarks, installed),
    [benchmarks, installed],
  )
  const contextTokens = snapshot?.estimatedTokens ?? 0
  const contextUsage = settings.numCtx ? (contextTokens / settings.numCtx) * 100 : 0

  return (
    <I18nContext.Provider value={i18n}>
      <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">L</div>
          <div>
            <strong>L.U.N.A.</strong>
            <span>{isSelfhostedEdition() ? i18n.t('app.subtitleSelfhosted') : i18n.t('app.subtitle')}</span>
          </div>
        </div>

        {settings.provider === 'selfhosted' ? (
          <div className="byok-pill" title={settings.selfhostedHost}>
            <span className="byok-pill-label">HOST</span>
            <strong>{displayModel}</strong>
          </div>
        ) : settings.provider === 'byok' ? (
          <div className="byok-pill" title={settings.byokBaseUrl}>
            <span className="byok-pill-label">BYOK</span>
            <strong>{settings.byokModel || 'model'}</strong>
          </div>
        ) : (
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
        )}

        <div className="topbar-status">
          <span className={`status-dot ${online ? 'status-dot--live' : ''}`} />
          <span className="muted topbar-online">{online ? 'ONLINE' : 'OFFLINE'}</span>
          {activeSyncTarget && (
            <span
              className="muted topbar-hide-mobile"
              title={syncState === 'error' ? i18n.t('sync.error') : i18n.t('sync.rev', { rev: syncRev ?? 0 })}
            >
              {syncState === 'syncing'
                ? i18n.t('sync.syncing')
                : syncState === 'error'
                  ? i18n.t('sync.errorShort')
                  : i18n.t('sync.syncedShort')}
            </span>
          )}
          <button type="button" className="ghost-button topbar-hide-mobile" onClick={() => setShowIntro(true)}>Intro</button>
          <button type="button" className="icon-button mobile-only" title="Comandi" aria-label="Comandi" onClick={() => setPaletteOpen(true)}>
            <LayoutGrid size={16} />
          </button>
          <button type="button" className="icon-button mobile-only" title="Intro" aria-label="Intro" onClick={() => setShowIntro(true)}>
            <HelpCircle size={16} />
          </button>
          <button
            type="button"
            className={`icon-button mobile-only${speakEnabled ? ' icon-button--live' : ''}`}
            title={speakEnabled ? 'Voce on' : 'Voce off'}
            aria-label="Risposte vocali"
            onClick={() => setSpeakEnabled((current) => {
              if (current) stopSpeaking()
              return !current
            })}
          >
            {speakEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
        </div>
      </header>

      <main className="workspace">
        <SideRail
          modelCount={models.length}
          dueCount={dueCount}
          active={railActive}
          onSelect={openRail}
        />

        <Chat
          commands={commands}
          sessionTitle={activeTitle}
          messages={messages}
          draft={draft}
          onDraft={setDraft}
          files={files}
          images={images}
          models={models.map((item) => item.name)}
          model={displayModel}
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
          onImage={(image) => void addImage(image)}
          onImageError={(message) => setError(message)}
          onRemoveFile={(name) => setFiles((current) => current.filter((file) => file.name !== name))}
          onRemoveImage={(name) => setImages((current) => current.filter((image) => image.name !== name))}
          onEdit={editMessage}
          onRegenerate={regenerate}
          onRegenerateWith={regenerateWith}
          onVerify={(message) => setVerifyMessage(message)}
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
            localStorage.setItem('luna-intro-seen', '1')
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
          sync={activeSyncTarget ? { state: syncState, rev: syncRev } : null}
          onSync={() => void runSync()}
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
            notify(i18n.t('chat.memoryUpdated'))
          }}
          onClose={() => setMemoryOpen(false)}
        />
      )}
      {studyOpen && files.length > 0 && (
        <Study
          files={files}
          model={activeModel}
          settings={settings}
          onAddToReview={addToReview}
          onClose={() => setStudyOpen(false)}
        />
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
              setError((caught as Error).message || i18n.t('chat.exportFailed')),
            )
          }}
          onExportAll={() => {
            void exportSessions(sessions).catch((caught) =>
              setError((caught as Error).message || i18n.t('chat.exportFailed')),
            )
          }}
          onImport={(file) => void handleImportSession(file)}
          onClose={() => setSessionsOpen(false)}
        />
      )}

      {reviewOpen && <Review cards={cards} onChange={setCards} onClose={() => setReviewOpen(false)} />}
      {notesOpen && (
        <Notes
          notes={notes}
          onChange={setNotes}
          sessionId={sessionId}
          onClose={() => setNotesOpen(false)}
        />
      )}
      {searchOpen && (
        <GlobalSearch
          sessions={sessions}
          notes={notes}
          files={files.map((file) => ({ name: file.name, text: file.text }))}
          onOpenSession={openSessionById}
          onOpenNote={() => {
            setSearchOpen(false)
            setNotesOpen(true)
          }}
          onClose={() => setSearchOpen(false)}
        />
      )}
      {verifyMessage && (
        <Verify
          message={verifyMessage}
          model={activeModel}
          settings={settings}
          onClose={() => setVerifyMessage(null)}
        />
      )}
      {paletteOpen && <CommandPalette actions={paletteActions} onClose={() => setPaletteOpen(false)} />}

      <MobileNav
        active={hasOverlay ? undefined : 'chat'}
        dueCount={dueCount}
        onSelect={(section) => {
          if (section === 'chat') {
            closeAllOverlays()
            if (!isNativeMobile()) window.setTimeout(() => document.getElementById('message-input')?.focus(), 0)
            return
          }
          closeAllOverlays()
          if (section === 'sessions') setSessionsOpen(true)
          if (section === 'settings') setSettingsOpen(true)
          if (section === 'notes') setNotesOpen(true)
          if (section === 'review') setReviewOpen(true)
        }}
      />

      {toast && <div className="toast">{toast}</div>}
      </div>
    </I18nContext.Provider>
  )
}
