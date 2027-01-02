import { SYSTEM_PROMPT } from './persona'
import { isNativeMobile, isSelfhostedEdition, selfhostedRuntime } from './platform'
import type { Lang } from './i18n'

export type Accent = 'cyan' | 'gold' | 'violet' | 'green'
export type UiScale = '0.9' | '1' | '1.15'
export type AIProvider = 'local' | 'byok' | 'selfhosted'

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
  provider: AIProvider
  byokBaseUrl: string
  byokApiKey: string
  byokModel: string
  selfhostedHost: string
  selfhostedModel: string
  selfhostedToken: string
}

export const DEFAULT_SETTINGS: ChatSettings = {
  systemPrompt: SYSTEM_PROMPT,
  temperature: 0.7,
  numCtx: isNativeMobile() ? 4096 : 8192,
  keepAlive: '30m',
  accent: 'cyan',
  uiScale: '1',
  highContrast: false,
  reduceMotion: false,
  deepReasoning: false,
  language: 'it',
  ocrImages: false,
  toolsEnabled: true,
  provider: isSelfhostedEdition() ? 'selfhosted' : isNativeMobile() ? 'byok' : 'local',
  byokBaseUrl: 'https://api.openai.com/v1',
  byokApiKey: '',
  byokModel: 'gpt-4o-mini',
  selfhostedHost: '',
  selfhostedModel: '',
  selfhostedToken: '',
}

const KEY = 'luna-settings'

function defaultProvider(parsed: Partial<ChatSettings>): AIProvider {
  if (isSelfhostedEdition()) return 'selfhosted'
  // Native builds have no bundled Ollama/Python runtime; always use BYOK
  // even when migrating settings from the web/desktop app.
  if (isNativeMobile()) return 'byok'
  return parsed.provider === 'byok' || parsed.provider === 'selfhosted' ? parsed.provider : 'local'
}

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
      provider: defaultProvider(parsed),
      byokBaseUrl: typeof parsed.byokBaseUrl === 'string' && parsed.byokBaseUrl.trim() ? parsed.byokBaseUrl : DEFAULT_SETTINGS.byokBaseUrl,
      byokApiKey: typeof parsed.byokApiKey === 'string' ? parsed.byokApiKey : '',
      byokModel: typeof parsed.byokModel === 'string' && parsed.byokModel.trim() ? parsed.byokModel : DEFAULT_SETTINGS.byokModel,
      selfhostedHost: typeof parsed.selfhostedHost === 'string' ? parsed.selfhostedHost : '',
      selfhostedModel: typeof parsed.selfhostedModel === 'string' ? parsed.selfhostedModel : '',
      selfhostedToken: typeof parsed.selfhostedToken === 'string' ? parsed.selfhostedToken : '',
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

export const SELFHOSTED_TOKEN_KEY = 'luna-selfhosted-token'
export const SELFHOSTED_HOST_KEY = 'luna-selfhosted-host'

let bootstrapped = false

/** Apply pairing/runtime config injected by the self-hosted server before the app renders. */
export function bootstrapSelfhostedSettings(): ChatSettings {
  const current = loadSettings()
  if (bootstrapped) return current
  bootstrapped = true
  let token = ''
  let host = ''
  try {
    token = localStorage.getItem(SELFHOSTED_TOKEN_KEY) ?? ''
    host = localStorage.getItem(SELFHOSTED_HOST_KEY) ?? ''
  } catch {
    return current
  }
  const runtime = selfhostedRuntime()
  if (!runtime && !token && !host) return current
  const next: ChatSettings = {
    ...current,
    provider: runtime ? 'selfhosted' : current.provider,
    selfhostedHost: runtime?.origin || host || current.selfhostedHost,
    selfhostedToken: token || current.selfhostedToken,
  }
  saveSettings(next)
  return next
}
