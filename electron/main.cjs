const { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { startSidecar, stopSidecar } = require('./sidecar.cjs')

const APP_ROOT = path.resolve(__dirname, '..')
const DIST = path.join(app.getAppPath(), 'dist')
const DEV_URL = process.env.LUNA_DEV_URL || 'http://localhost:5173'
const isDev = !app.isPackaged
const loadDist = !isDev || process.env.LUNA_LOAD_DIST === '1'
const isMac = process.platform === 'darwin'

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "connect-src 'self' app: http://127.0.0.1:* http://localhost:* ws://localhost:*",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
])

let mainWindow = null
let config = null
let quitting = false

function safeFile(url) {
  const parsed = new URL(url)
  const requested = decodeURIComponent(parsed.pathname || '/')
  const relative = requested === '/' ? 'index.html' : requested.replace(/^\/+/, '')
  const target = path.resolve(DIST, relative)
  if (target !== DIST && !target.startsWith(`${DIST}${path.sep}`)) return null
  return target
}

function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    const target = safeFile(request.url)
    if (!target) return new Response('Not found', { status: 404 })
    let file = target
    if (!fs.existsSync(file) && !path.extname(file)) {
      file = path.join(DIST, 'index.html')
    }
    if (!fs.existsSync(file)) {
      return new Response('Frontend non compilato. Esegui `npm run build`.', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      })
    }
    return net.fetch(pathToFileURL(file).toString())
  })
}

function configureSession() {
  const ses = session.defaultSession
  ses.webRequest.onHeadersReceived((details, callback) => {
    if (!details.url.startsWith('app://')) {
      callback({ responseHeaders: details.responseHeaders })
      return
    }
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [CSP],
        'X-Content-Type-Options': ['nosniff'],
      },
    })
  })
  ses.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write')
  })
  ses.setPermissionCheckHandler((_contents, permission) => permission === 'clipboard-sanitized-write')
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    show: false,
    backgroundColor: '#0c0d10',
    title: 'L.U.N.A.',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: isMac ? { x: 18, y: 20 } : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = url.startsWith('app://') || (!loadDist && url.startsWith(DEV_URL))
    if (!allowed) {
      event.preventDefault()
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    }
  })

  mainWindow.webContents.on('did-finish-load', () => {
    const classes = ['is-desktop', `is-${process.platform}`]
    void mainWindow?.webContents.executeJavaScript(
      `document.documentElement.classList.add(${classes.map((name) => JSON.stringify(name)).join(',')})`,
    )
  })

  if (loadDist) {
    await mainWindow.loadURL('app://luna/index.html')
    if (isDev && process.env.LUNA_DEVTOOLS === '1') {
      mainWindow.webContents.openDevTools({ mode: 'detach' })
    }
  } else {
    await mainWindow.loadURL(DEV_URL)
    if (process.env.LUNA_DEVTOOLS === '1') mainWindow.webContents.openDevTools({ mode: 'detach' })
  }
}

function registerIpc() {
  ipcMain.on('luna:config', (event) => {
    event.returnValue = config ?? {}
  })
  ipcMain.handle('luna:open-external', (_event, url) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false
    void shell.openExternal(url)
    return true
  })
  ipcMain.handle('luna:reveal-data', () => {
    if (config?.dataDir) void shell.openPath(config.dataDir)
  })
}

async function boot() {
  registerAppProtocol()
  configureSession()
  registerIpc()

  try {
    const started = await startSidecar({
      dataDir: app.getPath('userData'),
      logsDir: path.join(app.getPath('userData'), 'logs'),
    })
    config = {
      apiBase: started.apiBase,
      token: started.token,
      platform: process.platform,
      version: app.getVersion(),
      dataDir: app.getPath('userData'),
      isDesktop: true,
    }
  } catch (error) {
    const logPath = path.join(app.getPath('userData'), 'logs', 'backend.log')
    dialog.showErrorBox(
      'L.U.N.A. non riesce ad avviarsi',
      `${error instanceof Error ? error.message : String(error)}\n\nLog: ${logPath}`,
    )
    app.quit()
    return
  }

  await createWindow()
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(boot).catch((error) => {
    dialog.showErrorBox('Errore L.U.N.A.', error instanceof Error ? error.message : String(error))
    app.quit()
  })

  app.on('activate', () => {
    if (!mainWindow && config) void createWindow()
  })

  app.on('window-all-closed', () => {
    if (!isMac) app.quit()
  })

  app.on('before-quit', (event) => {
    if (quitting) return
    event.preventDefault()
    quitting = true
    void stopSidecar().finally(() => app.quit())
  })
}

app.setAboutPanelOptions({
  applicationName: 'L.U.N.A.',
  applicationVersion: app.getVersion(),
  copyright: 'Assistente di studio locale',
})
