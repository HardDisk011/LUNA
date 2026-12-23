const { spawn } = require('node:child_process')
const crypto = require('node:crypto')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')

const APP_ROOT = path.resolve(__dirname, '..')
const BACKEND_ROOT = process.env.LUNA_BACKEND_DIR || process.resourcesPath || APP_ROOT

let child = null
let token = null
let apiBase = null
let stopping = false
let logStream = null

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

function isFile(candidate) {
  try {
    return fs.statSync(candidate).isFile()
  } catch {
    return false
  }
}

function packagedBinary() {
  const candidates = [
    // electron-builder extraResources: to "backend/luna-backend" (mac/linux)
    path.join(BACKEND_ROOT, 'backend', 'luna-backend', 'luna-backend'),
    path.join(BACKEND_ROOT, 'backend', 'luna-backend', 'luna-backend.exe'),
    // alternate layouts
    path.join(BACKEND_ROOT, 'luna-backend', 'luna-backend'),
    path.join(BACKEND_ROOT, 'luna-backend', 'luna-backend.exe'),
    path.join(BACKEND_ROOT, 'backend', 'luna-backend'),
    path.join(BACKEND_ROOT, 'backend', 'luna-backend.exe'),
    path.join(BACKEND_ROOT, 'luna-backend'),
    path.join(BACKEND_ROOT, 'luna-backend.exe'),
  ]
  return candidates.find(isFile) ?? null
}

function packagedPython() {
  const candidates = process.platform === 'win32'
    ? [path.join(BACKEND_ROOT, 'python', 'python.exe')]
    : [
        path.join(BACKEND_ROOT, 'python', 'bin', 'python3'),
        path.join(BACKEND_ROOT, 'python', 'bin', 'python'),
      ]
  return candidates.find(isFile) ?? null
}

function backendCommand(forceDev) {
  if (!forceDev) {
    const binary = packagedBinary()
    if (binary) return { command: binary, args: [], cwd: path.dirname(binary), python: false }
    const python = packagedPython()
    if (python) return { command: python, args: ['-m', 'backend.sidecar'], cwd: BACKEND_ROOT, python: true }
  }
  return null
}

function devPython() {
  const candidates = process.platform === 'win32'
    ? [
        path.join(APP_ROOT, '.venv', 'Scripts', 'python.exe'),
        path.join(APP_ROOT, '.venv', 'Scripts', 'python'),
      ]
    : [path.join(APP_ROOT, '.venv', 'bin', 'python')]
  const venv = candidates.find(isFile)
  if (venv) return venv
  return process.env.LUNA_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
}

function appendLog(chunk) {
  if (!logStream) return
  logStream.write(chunk)
}

function waitForHealth(url, authToken, timeoutMs = 60000) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const tick = async () => {
      if (stopping) {
        reject(new Error('Avvio annullato.'))
        return
      }
      if (child && child.exitCode !== null) {
        reject(new Error(`Il backend Python è terminato (codice ${child.exitCode}).`))
        return
      }
      try {
        const response = await fetch(`${url}/api/health`, {
          headers: { Authorization: `Bearer ${authToken}` },
          signal: AbortSignal.timeout(2500),
        })
        if (response.ok) {
          resolve()
          return
        }
      } catch {
        // The sidecar is still starting up.
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error('Il backend Python non ha risposto in tempo.'))
        return
      }
      setTimeout(tick, 400)
    }
    void tick()
  })
}

async function startSidecar({ dataDir, logsDir }) {
  if (child && apiBase) return { apiBase, token }

  token = crypto.randomBytes(32).toString('hex')
  const port = await freePort()
  apiBase = `http://127.0.0.1:${port}`
  stopping = false

  fs.mkdirSync(logsDir, { recursive: true })
  logStream = fs.createWriteStream(path.join(logsDir, 'backend.log'), { flags: 'a' })
  appendLog(`\n--- ${new Date().toISOString()} avvio backend ${apiBase} ---\n`)

  const command = backendCommand(process.env.LUNA_FORCE_DEV === '1')
  const env = {
    ...process.env,
    LUNA_MODE: 'desktop',
    LUNA_PROVIDER: process.env.LUNA_PROVIDER || 'auto',
    LUNA_TOKEN: token,
    LUNA_BACKEND_LOG: path.join(logsDir, 'backend.log'),
    LUNA_PORT: String(port),
    LUNA_DATA_DIR: dataDir,
    LUNA_CORS: process.env.LUNA_CORS || '*',
    LUNA_ENGINE: process.env.LUNA_ENGINE || 'llamacpp',
    PYTHONUNBUFFERED: '1',
    PYTHONPATH: command?.python
      ? [BACKEND_ROOT, path.join(BACKEND_ROOT, 'site-packages')].join(path.delimiter)
      : APP_ROOT,
  }

  if (command) {
    child = spawn(command.command, command.args, {
      cwd: command.cwd,
      env,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } else {
    child = spawn(devPython(), ['-m', 'backend.sidecar'], {
      cwd: APP_ROOT,
      env,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  }

  child.stdout?.on('data', (chunk) => appendLog(chunk))
  child.stderr?.on('data', (chunk) => appendLog(chunk))
  child.on('exit', (code, signal) => {
    appendLog(`\n--- backend terminato code=${code} signal=${signal} ---\n`)
    if (!stopping) {
      child = null
      apiBase = null
    }
  })

  try {
    await waitForHealth(apiBase, token)
  } catch (error) {
    await stopSidecar()
    throw error
  }
  return { apiBase, token }
}

async function stopSidecar() {
  stopping = true
  const current = child
  child = null
  apiBase = null
  if (current && current.exitCode === null) {
    try {
      if (process.platform === 'win32') {
        spawn('taskkill', ['/pid', String(current.pid), '/T', '/F'], { stdio: 'ignore' })
      } else {
        process.kill(-current.pid, 'SIGTERM')
      }
    } catch {
      current.kill('SIGTERM')
    }
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        try {
          if (process.platform === 'win32') current.kill()
          else process.kill(-current.pid, 'SIGKILL')
        } catch {
          current.kill('SIGKILL')
        }
        resolve()
      }, 5000)
      current.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
  }
  if (logStream) {
    logStream.end()
    logStream = null
  }
}

module.exports = { startSidecar, stopSidecar }
