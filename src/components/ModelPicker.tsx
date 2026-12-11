import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Cpu, Download, Gauge, HardDrive, X } from 'lucide-react'

import { MODEL_CATALOG, type ModelOption } from '../lib/hardware'
import type { OllamaModel, PullProgress } from '../lib/ollama'

interface ModelPickerProps {
  models: OllamaModel[]
  activeModel: string
  recommendation: ModelOption | null
  benchmarkBest: ModelOption | null
  progress: (PullProgress & { model: string }) | null
  onSelect: (name: string) => Promise<boolean>
  onCancel: () => void
  onOpenManager: () => void
  onOpenBenchmark: () => void
}

export function ModelPicker({
  models,
  activeModel,
  recommendation,
  benchmarkBest,
  progress,
  onSelect,
  onCancel,
  onOpenManager,
  onOpenBenchmark,
}: ModelPickerProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const installed = new Set(models.map((model) => model.name))
  const choices = [...new Set([...models.map((model) => model.name), ...CATALOG_NAMES, activeModel])]

  useEffect(() => {
    const onPointer = (event: MouseEvent) => {
      if (progress) return
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    return () => document.removeEventListener('mousedown', onPointer)
  }, [progress])

  const select = async (name: string) => {
    const shouldClose = await onSelect(name)
    if (shouldClose) setOpen(false)
  }

  return (
    <div className="model-picker" ref={rootRef}>
      <button
        type="button"
        className="model-trigger"
        aria-label="Scegli modello"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Cpu size={14} />
        <span>{activeModel}</span>
        <ChevronDown size={13} className={open ? 'chevron-open' : ''} />
      </button>

      {open && (
        <div className="model-menu">
          <div className="model-menu-head">
            <span>// MODELLI LOCALI</span>
            <button type="button" className="icon-button" onClick={() => setOpen(false)} aria-label="Chiudi menu">
              <X size={14} />
            </button>
          </div>

          {benchmarkBest && (
            <div className="model-recommendation">
              <button type="button" onClick={() => void select(benchmarkBest.name)}>
                <Gauge size={14} />
                <div>
                  <strong>Più veloce: {benchmarkBest.name}</strong>
                  <small>{benchmarkBest.note}</small>
                </div>
              </button>
            </div>
          )}

          {!benchmarkBest && recommendation && (
            <div className="model-recommendation">
              <button type="button" onClick={() => void select(recommendation.name)}>
                <Cpu size={14} />
                <div>
                  <strong>Consigliato: {recommendation.name}</strong>
                  <small>{recommendation.note}</small>
                </div>
              </button>
            </div>
          )}

          <div className="model-menu-list">
            {choices.map((name) => {
              const isInstalled = installed.has(name)
              const isActive = name === activeModel
              return (
                <button
                  type="button"
                  key={name}
                  className={`model-option${isActive ? ' model-option--active' : ''}`}
                  onClick={() => void select(name)}
                >
                  {isActive ? <Check size={14} /> : <span className="model-option-dot" />}
                  <span>{MODEL_CATALOG.find((item) => item.name === name)?.label ?? name}</span>
                  <small>{isInstalled ? 'installato' : <><Download size={11} /> scarica</>}</small>
                </button>
              )
            })}
          </div>

          {progress && (
            <div className="download-progress pull-box">
              <div className="download-progress-label">
                <span>{progress.model}</span>
                <small>{progress.percent !== null ? `${progress.percent}%` : '…'}</small>
              </div>
              <div className="download-bar">
                <div style={{ width: `${progress.percent ?? 8}%` }} />
              </div>
              <p>{progress.status}</p>
              <button type="button" className="text-button" onClick={onCancel}>
                Annulla download
              </button>
            </div>
          )}

          <div className="model-menu-footer">
            <button type="button" className="menu-benchmark" onClick={onOpenBenchmark}>
              <Gauge size={13} /> Benchmark
            </button>
            <button type="button" className="menu-manager" onClick={onOpenManager}>
              <HardDrive size={13} /> Gestisci
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

const CATALOG_NAMES = [
  'qwen3.5:9b',
  'qwen3:8b',
  'deepseek-r1:8b',
  'qwen2.5:3b',
  'qwen2.5:1.5b',
]
