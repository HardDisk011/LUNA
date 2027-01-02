export function isNativeMobile(): boolean {
  if (typeof window === 'undefined') return false
  const w = window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }
  return Boolean(w.Capacitor?.isNativePlatform?.())
}

export function isNativeAndroid(): boolean {
  if (!isNativeMobile()) return false
  const w = window as Window & { Capacitor?: { getPlatform?: () => string } }
  return w.Capacitor?.getPlatform?.() === 'android'
}

export function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(max-width: 860px)').matches
}

export interface SelfhostedRuntime {
  host?: string
  origin: string
  version?: string
  hasToken?: boolean
}

declare global {
  interface Window {
    __LUNA_SELFHOSTED__?: SelfhostedRuntime
  }
}

/** Injected by the self-hosted server when serving the bundled web app. */
export function selfhostedRuntime(): SelfhostedRuntime | null {
  if (typeof window === 'undefined') return null
  return window.__LUNA_SELFHOSTED__ ?? null
}

/** Build-time edition or runtime web app served by a self-hosted server. */
export function isSelfhostedEdition(): boolean {
  return import.meta.env.VITE_LUNA_EDITION === 'selfhosted' || Boolean(selfhostedRuntime())
}
