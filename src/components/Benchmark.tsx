import { Activity, Trash2 } from 'lucide-react'

import type { BenchmarkResult } from '../lib/types'
import { Modal } from './Modal'

interface BenchmarkProps {
  results: BenchmarkResult[]
  running: string | null
  onRun: () => void
  onClear: () => void
  onClose: () => void
}

export function Benchmark({ results, running, onRun, onClear, onClose }: BenchmarkProps) {
  return (
    <Modal
      title="Benchmark modelli"
      subtitle="Velocità reale misurata sulla tua macchina, in token al secondo."
      onClose={onClose}
      wide
    >
      <div className="benchmark-toolbar">
        <button type="button" className="primary-button" onClick={onRun} disabled={Boolean(running)}>
          <Activity size={14} /> {running ? `Test di ${running}…` : 'Misura modello attivo'}
        </button>
        {results.length > 0 && (
          <button type="button" className="ghost-button" onClick={onClear}>
            <Trash2 size={14} /> Cancella storico
          </button>
        )}
      </div>

      {results.length === 0 ? (
        <div className="empty-state">
          <p>Nessuna misurazione. Avvia un benchmark per vedere i risultati.</p>
        </div>
      ) : (
        <div className="benchmark-list">
          {results.map((result) => (
            <div key={result.at} className="benchmark-row">
              <strong>{result.model}</strong>
              <span className="benchmark-speed">{result.tokensPerSecond} tok/s</span>
              <small>
                latenza {result.latencyMs} ms · totale {result.totalMs} ms ·{' '}
                {new Date(result.at).toLocaleString('it-IT')}
              </small>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
