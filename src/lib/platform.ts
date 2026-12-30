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

/** Build-time edition: set VITE_LUNA_EDITION=selfhosted for the self-hosted app. */
export function isSelfhostedEdition(): boolean {
  return import.meta.env.VITE_LUNA_EDITION === 'selfhosted'
}
