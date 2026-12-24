import { describe, expect, it } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../..')

describe('pwa assets', () => {
  it('has manifest and service worker', () => {
    expect(existsSync(resolve(root, 'public/manifest.webmanifest'))).toBe(true)
    expect(existsSync(resolve(root, 'public/sw.js'))).toBe(true)
    const manifest = JSON.parse(readFileSync(resolve(root, 'public/manifest.webmanifest'), 'utf8'))
    expect(manifest.name).toContain('L.U.N.A.')
    expect(manifest.display).toBe('standalone')
    const sw = readFileSync(resolve(root, 'public/sw.js'), 'utf8')
    expect(sw).toContain("const CACHE = 'luna-shell-v3'")
    expect(sw).toContain("url.pathname.startsWith('/api/')")
  })

  it('does not register the service worker on native Capacitor builds', () => {
    const main = readFileSync(resolve(root, 'src/main.tsx'), 'utf8')
    expect(main).toContain('!native')
    expect(main).toContain('isNativeMobile()')
  })
})
