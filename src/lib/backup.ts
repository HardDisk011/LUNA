import { loadSettings, saveSettings } from './settings'
import { loadSessions, saveSession, loadCurrentSessionId, saveCurrentSessionId } from './sessions'
import { loadNotes, saveNotes } from './notes'
import { loadCards, saveCards } from './srs'
import { loadAnnotations, saveAnnotations } from './annotations'
import { loadPresets, savePresets } from './presets'

export interface LunaBackup {
  format: 'luna-backup'
  version: 1
  exportedAt: string
  data: {
    settings?: unknown
    sessions?: unknown
    currentSessionId?: string | null
    notes?: unknown
    cards?: unknown
    annotations?: unknown
    presets?: unknown
    benchmarks?: unknown
  }
}

const BENCH_KEY = 'luna-benchmarks'

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export async function exportBackup(): Promise<LunaBackup> {
  const sessions = await loadSessions().catch(() => [])
  return {
    format: 'luna-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      settings: loadSettings(),
      sessions,
      currentSessionId: loadCurrentSessionId(),
      notes: loadNotes(),
      cards: loadCards(),
      annotations: loadAnnotations(),
      presets: loadPresets(),
      benchmarks: readJson(BENCH_KEY),
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseBackup(raw: string): LunaBackup {
  const parsed = JSON.parse(raw) as unknown
  if (!isRecord(parsed) || parsed.format !== 'luna-backup' || parsed.version !== 1 || !isRecord(parsed.data)) {
    throw new Error('invalid-backup')
  }
  return parsed as unknown as LunaBackup
}

export function importBackup(backup: LunaBackup): number {
  const data = backup.data
  let count = 0
  if (data.settings && isRecord(data.settings)) {
    saveSettings({ ...loadSettings(), ...(data.settings as Record<string, unknown>) } as never)
    count++
  }
  if (Array.isArray(data.sessions)) {
    // best-effort: also keep a legacy mirror for environments without IndexedDB
    try { localStorage.setItem('luna-sessions-v1', JSON.stringify(data.sessions)) } catch {}
    // async persist into IndexedDB
    void Promise.all((data.sessions as any[]).map((session) => saveSession(session))).catch(() => undefined)
    count += data.sessions.length
  }
  if (typeof data.currentSessionId === 'string' && data.currentSessionId) {
    saveCurrentSessionId(data.currentSessionId)
    count++
  }
  if (Array.isArray(data.notes)) {
    saveNotes(data.notes as never)
    count += data.notes.length
  }
  if (Array.isArray(data.cards)) {
    saveCards(data.cards as never)
    count += data.cards.length
  }
  if (Array.isArray(data.annotations)) {
    saveAnnotations(data.annotations as never)
    count += data.annotations.length
  }
  if (Array.isArray(data.presets)) {
    savePresets(data.presets as never)
    count += data.presets.length
  }
  if (Array.isArray(data.benchmarks)) {
    try {
      localStorage.setItem(BENCH_KEY, JSON.stringify(data.benchmarks))
      count += data.benchmarks.length
    } catch {
      // ignore quota
    }
  }
  return count
}

export async function downloadBackup() {
  const backup = await exportBackup()
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `luna-backup-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
}
