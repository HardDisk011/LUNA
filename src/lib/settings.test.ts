import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class MemoryStorage {
  store = new Map<string, string>()
  getItem(key: string) { return this.store.has(key) ? this.store.get(key)! : null }
  setItem(key: string, value: string) { this.store.set(key, value) }
  removeItem(key: string) { this.store.delete(key) }
  clear() { this.store.clear() }
}

beforeEach(() => {
  vi.resetModules()
  // @ts-expect-error test shim
  globalThis.localStorage = new MemoryStorage()
  vi.stubGlobal('window', {})
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('bootstrapSelfhostedSettings', () => {
  it('auto-configures provider and host from the server runtime injection', async () => {
    vi.stubGlobal('window', {
      __LUNA_SELFHOSTED__: {
        host: '192.168.1.10:3210',
        origin: 'http://192.168.1.10:3210',
        version: '2.4.0',
        hasToken: true,
      },
    })
    localStorage.setItem('luna-selfhosted-token', 'paired-token')
    const { bootstrapSelfhostedSettings, loadSettings } = await import('./settings')
    const result = bootstrapSelfhostedSettings()
    expect(result.provider).toBe('selfhosted')
    expect(result.selfhostedHost).toBe('http://192.168.1.10:3210')
    expect(result.selfhostedToken).toBe('paired-token')
    expect(loadSettings().provider).toBe('selfhosted')
  })

  it('preserves the selected provider when no runtime is injected', async () => {
    localStorage.setItem('luna-selfhosted-host', 'http://192.168.1.10:3210')
    localStorage.setItem('luna-settings', JSON.stringify({ provider: 'local' }))
    const { bootstrapSelfhostedSettings } = await import('./settings')
    expect(bootstrapSelfhostedSettings().provider).toBe('local')
  })
})
