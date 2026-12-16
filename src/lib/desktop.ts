export interface LunaDesktopConfig {
  apiBase: string
  token: string
  platform?: string
  version?: string
  dataDir?: string
  isDesktop?: boolean
  openExternal?: (url: string) => Promise<boolean>
  revealData?: () => Promise<void>
}

declare global {
  interface Window {
    luna?: LunaDesktopConfig
  }
}

export function desktopConfig(): LunaDesktopConfig | null {
  if (typeof window === 'undefined') return null
  return window.luna?.isDesktop ? window.luna : null
}

export function apiBase(): string {
  return desktopConfig()?.apiBase ?? import.meta.env.VITE_API_HOST ?? ''
}

export function authHeaders(extra: HeadersInit = {}): Headers {
  const headers = new Headers(extra)
  const token = desktopConfig()?.token
  if (token) headers.set('Authorization', `Bearer ${token}`)
  return headers
}

export function isDesktop(): boolean {
  return Boolean(desktopConfig())
}
