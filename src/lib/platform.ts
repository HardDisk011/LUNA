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
