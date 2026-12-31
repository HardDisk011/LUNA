import { describe, expect, it, beforeEach } from 'vitest'
import { exportBackup, importBackup, parseBackup } from './backup'

class MemoryStorage {
  store = new Map<string, string>()
  getItem(key: string) { return this.store.has(key) ? this.store.get(key)! : null }
  setItem(key: string, value: string) { this.store.set(key, value) }
  removeItem(key: string) { this.store.delete(key) }
  clear() { this.store.clear() }
}

beforeEach(() => {
  // @ts-expect-error test shim
  globalThis.localStorage = new MemoryStorage()
})

describe('backup', () => {
  it('round-trips data', async () => {
    localStorage.setItem('luna-settings', JSON.stringify({ theme: 'light', language: 'en' }))
    localStorage.setItem('luna-sessions-v1', JSON.stringify([{ id: 's1', title: 'Hi', messages: [], updatedAt: 1 }]))
    localStorage.setItem('luna-notes-v1', JSON.stringify([{ id: 'n1', title: 'N', body: 'b', updatedAt: 1 }]))
    const backup = await exportBackup()
    expect(backup.format).toBe('luna-backup')
    expect(backup.version).toBe(1)

    localStorage.clear()
    const count = importBackup(parseBackup(JSON.stringify(backup)))
    expect(count).toBeGreaterThan(0)
    expect(localStorage.getItem('luna-settings')).toContain('"language":"en"')
    expect(localStorage.getItem('luna-sessions-v1')).toContain('s1')
    expect(localStorage.getItem('luna-notes-v1')).toContain('n1')
  })

  it('rejects invalid backup', () => {
    expect(() => parseBackup('{"foo":1}')).toThrow()
  })
})
