import { useRef, useState } from 'react'
import { Plus, RotateCcw, Save, Trash2, Download, Upload, QrCode } from 'lucide-react'

import { PERSONA_PRESETS } from '../lib/persona'
import { isNativeMobile, isSelfhostedEdition } from '../lib/platform'
import { checkSelfhosted, listSelfhostedModels, normalizeSelfhostedHost } from '../lib/selfhosted'
import type { PromptPreset } from '../lib/presets'
import {
  DEFAULT_SETTINGS,
  SELFHOSTED_HOST_KEY,
  SELFHOSTED_TOKEN_KEY,
  type Accent,
  type ChatSettings,
  type UiScale,
} from '../lib/settings'
import { LANG_LABELS, useI18n, type Lang } from '../lib/i18n'
import { downloadBackup, importBackup, parseBackup } from '../lib/backup'
import { Modal } from './Modal'

interface SettingsProps {
  settings: ChatSettings
  onChange: (settings: ChatSettings) => void
  presets: PromptPreset[]
  onPresetsChange: (presets: PromptPreset[]) => void
  sync?: { state: 'idle' | 'syncing' | 'synced' | 'error'; rev: number | null } | null
  onSync?: () => void
  onClose: () => void
}

const ACCENTS: { value: Accent; label: string }[] = [
  { value: 'cyan', label: 'Ciano' },
  { value: 'gold', label: 'Oro' },
  { value: 'violet', label: 'Viola' },
  { value: 'green', label: 'Verde' },
]

const SCALES: UiScale[] = ['0.9', '1', '1.15']

function parsePairingLink(raw: string): { host: string; token: string } | null {
  const value = raw.trim()
  if (!value) return null
  try {
    const url = new URL(value.includes('://') ? value : `http://${value}`)
    const host = url.host || url.pathname.replace(/^\/+/, '')
    const token = url.searchParams.get('token') || new URLSearchParams(url.hash.replace(/^#/, '')).get('token') || ''
    if (!host) return null
    return { host, token }
  } catch {
    return null
  }
}

export function Settings({ settings, onChange, presets, onPresetsChange, sync, onSync, onClose }: SettingsProps) {
  const { t } = useI18n()
  const [presetName, setPresetName] = useState('')
  const [testing, setTesting] = useState(false)
  const [serverStatus, setServerStatus] = useState<string | null>(null)
  const [serverModels, setServerModels] = useState<string[]>([])
  const [pairLink, setPairLink] = useState('')
  const [pairStatus, setPairStatus] = useState<string | null>(null)
  const [backupStatus, setBackupStatus] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const update = <K extends keyof ChatSettings>(key: K, value: ChatSettings[K]) => {
    try {
      if (key === 'selfhostedHost') localStorage.setItem(SELFHOSTED_HOST_KEY, String(value ?? ''))
      if (key === 'selfhostedToken') localStorage.setItem(SELFHOSTED_TOKEN_KEY, String(value ?? ''))
    } catch {
      return
    }
    onChange({ ...settings, [key]: value })
  }

  const testServer = async () => {
    setTesting(true)
    setServerStatus(null)
    try {
      normalizeSelfhostedHost(settings.selfhostedHost)
    } catch {
      setServerStatus(t('settings.selfhostedInvalid'))
      setTesting(false)
      return
    }
    try {
      if (!(await checkSelfhosted(settings))) {
        setServerStatus(t('settings.selfhostedOffline'))
        return
      }
      const found = (await listSelfhostedModels(settings)).map((model) => model.name)
      setServerModels(found)
      setServerStatus(
        found.length
          ? t('settings.selfhostedConnected', { models: found.join(', ') })
          : t('settings.selfhostedNoModels'),
      )
    } catch {
      setServerStatus(t('settings.selfhostedInvalid'))
    } finally {
      setTesting(false)
    }
  }

  const savePreset = () => {
    const name = presetName.trim()
    if (!name) return
    const existing = presets.find((preset) => preset.name.toLowerCase() === name.toLowerCase())
    const next: PromptPreset = {
      id: existing?.id ?? globalThis.crypto?.randomUUID?.() ?? `${Date.now()}`,
      name,
      prompt: settings.systemPrompt,
      temperature: settings.temperature,
    }
    onPresetsChange([next, ...presets.filter((preset) => preset.id !== next.id)].slice(0, 20))
    setPresetName('')
  }

  const applyPreset = (preset: PromptPreset) => {
    onChange({
      ...settings,
      systemPrompt: preset.prompt,
      temperature: typeof preset.temperature === 'number' ? preset.temperature : settings.temperature,
    })
  }

  const doExport = async () => {
    try {
      await downloadBackup()
      setBackupStatus(t('settings.backupExported'))
    } catch {
      setBackupStatus(t('settings.backupInvalid'))
    }
  }

  const doImport = async (file: File | undefined) => {
    if (!file) return
    try {
      const raw = await file.text()
      const backup = parseBackup(raw)
      const count = importBackup(backup)
      setBackupStatus(t('settings.backupImported', { count }))
      onChange(loadSettingsAfterImport())
    } catch {
      setBackupStatus(t('settings.backupInvalid'))
    }
  }

  function loadSettingsAfterImport(): ChatSettings {
    try {
      return JSON.parse(localStorage.getItem('luna-settings') || 'null') ?? settings
    } catch {
      return settings
    }
  }

  let adminUrl = ''
  try {
    adminUrl = `${normalizeSelfhostedHost(settings.selfhostedHost)}/admin`
  } catch {}

  const applyPairing = () => {
    const parsed = parsePairingLink(pairLink)
    if (!parsed) {
      setPairStatus(t('settings.pairInvalid'))
      return
    }
    const token = parsed.token || settings.selfhostedToken
    onChange({
      ...settings,
      provider: 'selfhosted',
      selfhostedHost: parsed.host,
      selfhostedToken: token,
    })
    try {
      localStorage.setItem(SELFHOSTED_HOST_KEY, parsed.host)
      if (token) localStorage.setItem(SELFHOSTED_TOKEN_KEY, token)
    } catch {}
    setPairStatus(t('settings.pairSuccess'))
  }

  return (
    <Modal
      title={t("settings.title")}
      subtitle={t("settings.subtitle")}
      onClose={onClose}
      wide
    >
      <div className="settings-grid">
        <section className="settings-section">
          <h3>{t("settings.persona")}</h3>
          <div className="preset-row">
            {PERSONA_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`preset-button${settings.systemPrompt === preset.prompt ? ' preset-button--active' : ''}`}
                onClick={() => update('systemPrompt', preset.prompt)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <textarea
            className="settings-textarea"
            value={settings.systemPrompt}
            onChange={(event) => update('systemPrompt', event.target.value)}
            rows={8}
            aria-label="System prompt"
          />

          <h3 className="settings-subhead">I tuoi preset</h3>
          <div className="preset-save-row">
            <input
              value={presetName}
              onChange={(event) => setPresetName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') savePreset()
              }}
              placeholder={t('settings.presetName')}
              aria-label={t('settings.presetName')}
            />
            <button type="button" className="ghost-button" onClick={savePreset} disabled={!presetName.trim()}>
              <Plus size={14} /> Salva
            </button>
          </div>
          {presets.length === 0 ? (
            <p className="settings-hint">Salva il prompt corrente per riusarlo con /nome-preset.</p>
          ) : (
            <div className="preset-list">
              {presets.map((preset) => (
                <div key={preset.id} className="preset-item">
                  <button type="button" onClick={() => applyPreset(preset)}>
                    <strong>{preset.name}</strong>
                    <span>{preset.prompt.slice(0, 46)}…</span>
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    title={t('settings.deletePreset')}
                    onClick={() => onPresetsChange(presets.filter((item) => item.id !== preset.id))}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="settings-section">
          <h3>{t("settings.model")}</h3>
          <label className="field-label">
            Temperatura <span>{settings.temperature.toFixed(2)}</span>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={settings.temperature}
              onChange={(event) => update('temperature', Number(event.target.value))}
            />
          </label>
          <label className="field-label">
            Contesto (token) <span>{settings.numCtx}</span>
            <input
              type="range"
              min={2048}
              max={65536}
              step={1024}
              value={settings.numCtx}
              onChange={(event) => update('numCtx', Number(event.target.value))}
            />
          </label>
          <label className="field-label">
            Keep alive
            <select value={settings.keepAlive} onChange={(event) => update('keepAlive', event.target.value)}>
              <option value="0">Subito</option>
              <option value="5m">5 minuti</option>
              <option value="30m">30 minuti</option>
              <option value="1h">1 ora</option>
            </select>
          </label>
          <label className="field-label">
            {t('settings.language')}
            <select
              value={settings.language}
              onChange={(event) => update('language', event.target.value as Lang)}
            >
              {(Object.keys(LANG_LABELS) as Lang[]).map((code) => (
                <option key={code} value={code}>{LANG_LABELS[code]}</option>
              ))}
            </select>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={settings.toolsEnabled}
              onChange={(event) => update('toolsEnabled', event.target.checked)}
            />
            {t('settings.tools')}
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={settings.ocrImages}
              onChange={(event) => update('ocrImages', event.target.checked)}
            />
            {t('settings.ocr')}
          </label>

          <h3 className="settings-subhead">{t('settings.provider')}</h3>
          {!isNativeMobile() && (
            <label className="field-label">
              {t('settings.providerMode')}
              <select
                value={settings.provider}
                onChange={(event) => update('provider', event.target.value as ChatSettings['provider'])}
              >
                <option value="local">{t('settings.providerLocal')}</option>
                <option value="byok">{t('settings.providerByok')}</option>
                <option value="selfhosted">{t('settings.providerSelfhosted')}</option>
              </select>
            </label>
          )}
          {settings.provider === 'selfhosted' || isSelfhostedEdition() ? (
            <>
              <p className="settings-hint">{t('settings.selfhostedHint')}</p>
              <label className="field-label">
                {t('settings.selfhostedHost')}
                <input
                  type="text"
                  inputMode="url"
                  value={settings.selfhostedHost}
                  onChange={(event) => {
                    setServerStatus(null)
                    update('selfhostedHost', event.target.value)
                  }}
                  placeholder="192.168.1.10:3210"
                  autoComplete="off"
                />
              </label>
              <label className="field-label">
                {t('settings.selfhostedModel')}
                <input
                  type="text"
                  value={settings.selfhostedModel}
                  onChange={(event) => update('selfhostedModel', event.target.value)}
                  placeholder={t('settings.selfhostedModelPlaceholder')}
                  list="luna-selfhosted-models"
                  autoComplete="off"
                />
                <datalist id="luna-selfhosted-models">
                  {serverModels.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </label>
              <label className="field-label">
                {t('settings.selfhostedToken')}
                <input
                  type="password"
                  value={settings.selfhostedToken}
                  onChange={(event) => {
                    setServerStatus(null)
                    update('selfhostedToken', event.target.value)
                  }}
                  placeholder="LUNA_SELFHOSTED_TOKEN"
                  autoComplete="off"
                />
              </label>
              <p className="settings-hint">{t('settings.selfhostedTokenHint')}</p>
              <button
                type="button"
                className="ghost-button"
                disabled={testing || !settings.selfhostedHost.trim()}
                onClick={() => void testServer()}
              >
                {testing ? t('settings.selfhostedTesting') : t('settings.selfhostedTest')}
              </button>
              {serverStatus && <p className="settings-hint">{serverStatus}</p>}
              <p className="settings-hint">
                {t('settings.selfhostedInstall', { script: 'scripts/install-selfhosted-server.sh' })}
              </p>

              <div className="field-block">
                <div className="field-label">
                  <span>{t('settings.pairTitle')}</span>
                  <p className="field-hint">{t('settings.pairHint')}</p>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    value={pairLink}
                    onChange={(event) => setPairLink(event.target.value)}
                    placeholder="http://192.168.1.10:3210/pair#token=..."
                    aria-label={t('settings.pairPaste')}
                    style={{ flex: 1, minWidth: 180 }}
                  />
                  <button type="button" className="ghost-button" onClick={applyPairing}>
                    <QrCode size={14} /> {t('settings.pairApply')}
                  </button>
                </div>
                <p className="field-hint">{t('settings.pairCameraUnavailable')}</p>
                {pairStatus && <p className="field-hint" role="status">{pairStatus}</p>}
              </div>

              {settings.selfhostedHost.trim() && (
                <p className="settings-hint">
                  <a
                    className="link-inline"
                    href={adminUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t('settings.selfhostedAdmin')}
                  </a>
                </p>
              )}

              {sync && (
                <div className="field-block">
                  <div className="field-label">
                    <span>{t('settings.syncTitle')}</span>
                    <p className="field-hint">{t('settings.syncHint')}</p>
                  </div>
                  <div className="row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="ghost-button" onClick={onSync} disabled={sync.state === 'syncing'}>
                      {sync.state === 'syncing' ? t('sync.syncing') : t('sync.syncNow')}
                    </button>
                    <p className="field-hint" role="status">
                      {sync.state === 'error'
                        ? t('sync.error')
                        : t('sync.synced', { rev: sync.rev ?? 0 })}
                    </p>
                  </div>
                </div>
              )}
            </>
          ) : isNativeMobile() ? (
            <p className="settings-hint">
              Su Android L.U.N.A. usa esclusivamente la modalità BYOK: inserisci un endpoint
              OpenAI-compatible (anche http:// su una LAN locale, ad esempio Ollama o llama.cpp
              sul tuo computer) e la relativa chiave.
            </p>
          ) : null}
          {settings.provider === 'byok' && (
            <>
              <label className="field-label">
                Base URL (OpenAI-compatible)
                <input
                  type="url"
                  value={settings.byokBaseUrl}
                  onChange={(event) => update('byokBaseUrl', event.target.value)}
                  placeholder="https://api.openai.com/v1"
                />
              </label>
              <label className="field-label">
                API key
                <input
                  type="password"
                  value={settings.byokApiKey}
                  onChange={(event) => update('byokApiKey', event.target.value)}
                  placeholder="sk-..."
                  autoComplete="off"
                />
              </label>
              <label className="field-label">
                Modello
                <input
                  type="text"
                  value={settings.byokModel}
                  onChange={(event) => update('byokModel', event.target.value)}
                  placeholder="gpt-4o-mini"
                />
              </label>
              <p className="settings-hint">La chiave viene salvata solo sul dispositivo (localStorage). Nessun backend LUNA richiesto in modalità BYOK.</p>
            </>
          )}
        </section>

        <section className="settings-section">
          <h3>{t("settings.appearance")}</h3>
          <div className="preset-row">
            {ACCENTS.map((accent) => (
              <button
                key={accent.value}
                type="button"
                className={`preset-button${settings.accent === accent.value ? ' preset-button--active' : ''}`}
                onClick={() => update('accent', accent.value)}
              >
                <span className={`accent-swatch accent-swatch--${accent.value}`} />
                {accent.label}
              </button>
            ))}
          </div>
          <div className="preset-row">
            {SCALES.map((scale) => (
              <button
                key={scale}
                type="button"
                className={`preset-button${settings.uiScale === scale ? ' preset-button--active' : ''}`}
                onClick={() => update('uiScale', scale)}
              >
                Testo {scale === '0.9' ? 'piccolo' : scale === '1' ? 'normale' : 'grande'}
              </button>
            ))}
          </div>
          <label className="check-row">
            <input
              type="checkbox"
              checked={settings.highContrast}
              onChange={(event) => update('highContrast', event.target.checked)}
            />
            {t('settings.contrast')}
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={settings.reduceMotion}
              onChange={(event) => update('reduceMotion', event.target.checked)}
            />
            {t('settings.reduceMotion')}
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={settings.deepReasoning}
              onChange={(event) => update('deepReasoning', event.target.checked)}
            />
            {t('settings.deep')}
          </label>
        </section>
      </div>

      <div className="field-block" style={{ marginTop: 12 }}>
        <div className="field-label">
          <span>{t('settings.backupTitle')}</span>
          <p className="field-hint">{t('settings.backupHint')}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="ghost-button" onClick={() => void doExport()}>
            <Download size={14} /> {t('settings.backupExport')}
          </button>
          <button type="button" className="ghost-button" onClick={() => fileRef.current?.click()}>
            <Upload size={14} /> {t('settings.backupImport')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(event) => {
              const file = event.target.files?.[0]
              void doImport(file)
              event.currentTarget.value = ''
            }}
          />
        </div>
        {backupStatus && <p className="field-hint" role="status">{backupStatus}</p>}
      </div>

      <div className="modal-actions">
        <button type="button" className="ghost-button" onClick={() => onChange(DEFAULT_SETTINGS)}>
          <RotateCcw size={14} /> {t('settings.reset')}
        </button>
        <button type="button" className="primary-button" onClick={onClose}>
          <Save size={14} /> {t('settings.saveClose')}
        </button>
      </div>
    </Modal>
  )
}
