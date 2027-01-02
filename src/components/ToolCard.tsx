import { useState } from 'react'
import { Calculator, Globe, LineChart, Ruler, Sigma, TriangleAlert } from 'lucide-react'

import { useI18n } from '../lib/i18n'
import type { ToolRun } from '../lib/tools'
import { Plot } from './Plot'

const ICONS = {
  calculator: Calculator,
  plot_function: LineChart,
  convert_units: Ruler,
  physics_constant: Sigma,
  web_fetch: Globe,
  web_search: Globe,
} as const

export function ToolCard({ run }: { run: ToolRun }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(run.name !== 'web_fetch' && run.name !== 'web_search')
  const Icon = ICONS[run.name] ?? Sigma
  const hasPlot = Boolean(run.points && run.points.length > 1)
  const detail = run.status === 'error' ? run.summary : run.result ?? ''
  const labelX = typeof run.meta?.xLabel === 'string' && run.meta.xLabel !== 'x' ? run.meta.xLabel : undefined
  const labelY = typeof run.meta?.yLabel === 'string' && run.meta.yLabel !== 'y' ? run.meta.yLabel : undefined

  return (
    <div className={`tool-card${run.status === 'error' ? ' tool-card--error' : ''}`}>
      <div className="tool-card-head">
        <span className="tool-card-icon">
          {run.status === 'error' ? <TriangleAlert size={14} /> : <Icon size={14} />}
        </span>
        <div className="tool-card-title">
          <strong>{run.name.replace(/_/g, ' ')}</strong>
          <span>{run.summary}</span>
        </div>
        {(detail || hasPlot) && run.name !== 'plot_function' && (
          <button type="button" className="text-button" onClick={() => setOpen((value) => !value)}>
            {open ? t('common.close') : t('tool.details')}
          </button>
        )}
      </div>

      {hasPlot && run.points && (
        <Plot points={run.points} expression={run.expression} xLabel={labelX} yLabel={labelY} />
      )}

      {open && detail && !hasPlot && run.name !== 'calculator' && (
        <pre className="tool-card-detail">{detail.slice(0, 4000)}</pre>
      )}
      {open && detail && run.name === 'calculator' && <div className="tool-card-value">{detail}</div>}
    </div>
  )
}
