import { SYSTEM_PROMPT } from './persona'
import type { Lang } from './i18n'

export type Accent = 'cyan' | 'gold' | 'violet' | 'green'
export type UiScale = '0.9' | '1' | '1.15'

export interface ChatSettings {
  systemPrompt: string
  temperature: number
  numCtx: number
  keepAlive: string
  accent: Accent
  uiScale: UiScale
  highContrast: boolean
  reduceMotion: boolean
  deepReasoning: boolean
  language: Lang
  ocrImages: boolean
  toolsEnabled: boolean
}

export const DEFAULT_SETTINGS: ChatSettings = {
  systemPrompt: SYSTEM_PROMPT,
  temperature: 0.7,
  numCtx: 8192,
  keepAlive: '30m',
  accent: 'cyan',
  uiScale: '1',
  highContrast: false,
  reduceMotion: false,
  deepReasoning: false,
  language: 'it',
  ocrImages: false,
  toolsEnabled: true,
}

const KEY = 'luna-settings'

export function loadSettings(): ChatSettings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULT_SETTINGS
    const parsed = JSON.parse(raw) as Partial<ChatSettings>
    return {
      systemPrompt:
        typeof parsed.systemPrompt === 'string' ? parsed.systemPrompt : DEFAULT_SETTINGS.systemPrompt,
      temperature:
        typeof parsed.temperature === 'number' && parsed.temperature >= 0 && parsed.temperature <= 2
          ? parsed.temperature
          : DEFAULT_SETTINGS.temperature,
      numCtx:
        typeof parsed.numCtx === 'number' && parsed.numCtx >= 1024 && parsed.numCtx <= 131072
          ? parsed.numCtx
          : DEFAULT_SETTINGS.numCtx,
      keepAlive: typeof parsed.keepAlive === 'string' ? parsed.keepAlive : DEFAULT_SETTINGS.keepAlive,
      accent: ['cyan', 'gold', 'violet', 'green'].includes(parsed.accent ?? '')
        ? (parsed.accent as Accent)
        : DEFAULT_SETTINGS.accent,
      uiScale: ['0.9', '1', '1.15'].includes(parsed.uiScale ?? '')
        ? (parsed.uiScale as UiScale)
        : DEFAULT_SETTINGS.uiScale,
      highContrast: typeof parsed.highContrast === 'boolean' ? parsed.highContrast : false,
      reduceMotion: typeof parsed.reduceMotion === 'boolean' ? parsed.reduceMotion : false,
      deepReasoning: typeof parsed.deepReasoning === 'boolean' ? parsed.deepReasoning : false,
      language: (['it','en','es','fr','de','pt'].includes(parsed.language as string)
        ? (parsed.language as Lang)
        : DEFAULT_SETTINGS.language),
      ocrImages: typeof parsed.ocrImages === 'boolean' ? parsed.ocrImages : false,
      toolsEnabled: typeof parsed.toolsEnabled === 'boolean' ? parsed.toolsEnabled : true,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveSettings(settings: ChatSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    return
  }
}
