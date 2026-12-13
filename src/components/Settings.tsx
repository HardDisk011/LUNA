import { useState } from 'react'
import { Plus, RotateCcw, Save, Trash2 } from 'lucide-react'

import { PERSONA_PRESETS } from '../lib/persona'
import type { PromptPreset } from '../lib/presets'
import { DEFAULT_SETTINGS, type Accent, type ChatSettings, type UiScale } from '../lib/settings'
import { Modal } from './Modal'

interface SettingsProps {
  settings: ChatSettings
  onChange: (settings: ChatSettings) => void
  presets: PromptPreset[]
  onPresetsChange: (presets: PromptPreset[]) => void
  onClose: () => void
}

const ACCENTS: { value: Accent; label: string }[] = [
  { value: 'cyan', label: 'Ciano' },
  { value: 'gold', label: 'Oro' },
  { value: 'violet', label: 'Viola' },
  { value: 'green', label: 'Verde' },
]

const SCALES: UiScale[] = ['0.9', '1', '1.15']

export function Settings({ settings, onChange, presets, onPresetsChange, onClose }: SettingsProps) {
  const [presetName, setPresetName] = useState('')
  const update = <K extends keyof ChatSettings>(key: K, value: ChatSettings[K]) =>
    onChange({ ...settings, [key]: value })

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

  return (
    <Modal
      title="Impostazioni di L.U.N.A."
      subtitle="Personalizza voce, persona, contesto e aspetto."
      onClose={onClose}
      wide
    >
      <div className="settings-grid">
        <section className="settings-section">
          <h3>Persona</h3>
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
              placeholder="Nome del preset"
              aria-label="Nome del preset"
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
                    title="Elimina preset"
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
          <h3>Modello</h3>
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
            Lingua dell'interfaccia
            <select
              value={settings.language}
              onChange={(event) => update('language', event.target.value === 'en' ? 'en' : 'it')}
            >
              <option value="it">Italiano</option>
              <option value="en">English</option>
            </select>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={settings.toolsEnabled}
              onChange={(event) => update('toolsEnabled', event.target.checked)}
            />
            Strumenti (calcoli, grafici, conversioni, web)
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={settings.ocrImages}
              onChange={(event) => update('ocrImages', event.target.checked)}
            />
            OCR automatico delle immagini allegate
          </label>
        </section>

        <section className="settings-section">
          <h3>Aspetto e accessibilità</h3>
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
            Contrasto elevato
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={settings.reduceMotion}
              onChange={(event) => update('reduceMotion', event.target.checked)}
            />
            Riduci le animazioni
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={settings.deepReasoning}
              onChange={(event) => update('deepReasoning', event.target.checked)}
            />
            Ragionamento profondo (più lento, più accurato)
          </label>
        </section>
      </div>

      <div className="modal-actions">
        <button type="button" className="ghost-button" onClick={() => onChange(DEFAULT_SETTINGS)}>
          <RotateCcw size={14} /> Ripristina
        </button>
        <button type="button" className="primary-button" onClick={onClose}>
          <Save size={14} /> Salva e chiudi
        </button>
      </div>
    </Modal>
  )
}
