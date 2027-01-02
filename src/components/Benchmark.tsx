import { Activity, Trash2 } from 'lucide-react'

import { useI18n } from '../lib/i18n'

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
  const { t } = useI18n()
  return (
    <Modal
      title={t('benchmark.title')}
      subtitle={t('benchmark.subtitle')}
      onClose={onClose}
      wide
    >
      <div className="benchmark-toolbar">
        <button type="button" className="primary-button" onClick={onRun} disabled={Boolean(running)}>
          <Activity size={14} /> {running ? t('benchmark.testing', { model: running }) : t('benchmark.runActive')}
        </button>
        {results.length > 0 && (
          <button type="button" className="ghost-button" onClick={onClear}>
            <Trash2 size={14} /> {t('benchmark.clearHistory')}
          </button>
        )}
      </div>

      {results.length === 0 ? (
        <div className="empty-state">
          <p>{t('benchmark.empty')}</p>
        </div>
      ) : (
        <div className="benchmark-list">
          {results.map((result) => (
            <div key={result.at} className="benchmark-row">
              <strong>{result.model}</strong>
              <span className="benchmark-speed">{result.tokensPerSecond} tok/s</span>
              <small>
                {t('benchmark.latency', { ms: result.latencyMs })} · {t('benchmark.total', { ms: result.totalMs })} ·{' '}
                {new Date(result.at).toLocaleString('it-IT')}
              </small>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
