import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { StatusBar, Style } from '@capacitor/status-bar'

import App from './App'
import { isNativeMobile, isSelfhostedEdition } from './lib/platform'
import { bootstrapSelfhostedSettings } from './lib/settings'
import './styles.css'

bootstrapSelfhostedSettings()
if (isSelfhostedEdition()) document.title = 'L.U.N.A. Self-Hosted'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

const desktop = typeof window !== 'undefined' && Boolean((window as any).luna?.isDesktop)
const native = isNativeMobile()

if (native) {
  // Match the dark WebView UI and keep the status bar outside the app content.
  void StatusBar.setOverlaysWebView({ overlay: false })
    .then(() => StatusBar.setStyle({ style: Style.Dark }))
    .then(() => StatusBar.setBackgroundColor({ color: '#0c0d10' }))
    .catch(() => undefined)
}

// The PWA service worker is only for web installs. Capacitor serves the bundled
// assets locally; registering a SW there can serve stale bundles after updates.
if (import.meta.env.PROD && !desktop && !native && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js')
  })
}
