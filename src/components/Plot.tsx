import { useMemo } from 'react'

import type { PlotPoint } from '../lib/tools'
import { useI18n } from '../lib/i18n'
import { formatNumber } from '../lib/tools'

interface PlotProps {
  points: PlotPoint[]
  expression?: string
  xLabel?: string
  yLabel?: string
  height?: number
}

const WIDTH = 640
const PAD = { top: 18, right: 20, bottom: 40, left: 54 }

function niceStep(span: number): number {
  if (!Number.isFinite(span) || span <= 0) return 1
  const rough = span / 6
  const power = 10 ** Math.floor(Math.log10(rough))
  const normalized = rough / power
  const step = normalized >= 5 ? 5 : normalized >= 2 ? 2 : 1
  return step * power
}

export function Plot({ points, expression, xLabel, yLabel, height = 260 }: PlotProps) {
  const { t } = useI18n()
  const chart = useMemo(() => {
    if (points.length < 2) return null
    const xs = points.map((point) => point.x)
    const ys = points.map((point) => point.y)
    let xMin = Math.min(...xs)
    let xMax = Math.max(...xs)
    let yMin = Math.min(...ys)
    let yMax = Math.max(...ys)
    if (xMin === xMax) {
      xMin -= 1
      xMax += 1
    }
    if (yMin === yMax) {
      yMin -= 1
      yMax += 1
    }
    const yPad = (yMax - yMin) * 0.08
    yMin -= yPad
    yMax += yPad
    const plotWidth = WIDTH - PAD.left - PAD.right
    const plotHeight = height - PAD.top - PAD.bottom
    const scaleX = (x: number) => PAD.left + ((x - xMin) / (xMax - xMin)) * plotWidth
    const scaleY = (y: number) => PAD.top + (1 - (y - yMin) / (yMax - yMin)) * plotHeight
    const path = points
      .map((point, index) => `${index === 0 ? 'M' : 'L'}${scaleX(point.x).toFixed(2)} ${scaleY(point.y).toFixed(2)}`)
      .join(' ')
    const xStep = niceStep(xMax - xMin)
    const yStep = niceStep(yMax - yMin)
    const xTicks: number[] = []
    for (let value = Math.ceil(xMin / xStep) * xStep; value <= xMax + 1e-9; value += xStep) xTicks.push(value)
    const yTicks: number[] = []
    for (let value = Math.ceil(yMin / yStep) * yStep; value <= yMax + 1e-9; value += yStep) yTicks.push(value)
    const zeroY = yMin <= 0 && yMax >= 0 ? scaleY(0) : null
    const zeroX = xMin <= 0 && xMax >= 0 ? scaleX(0) : null
    return { scaleX, scaleY, path, xTicks, yTicks, zeroX, zeroY, plotWidth, plotHeight }
  }, [points, height])

  if (!chart) return <div className="plot-empty">{t('plot.empty')}</div>

  return (
    <figure className="plot-figure">
      <svg
        className="plot-svg"
        viewBox={`0 0 ${WIDTH} ${height}`}
        role="img"
        aria-label={`Grafico ${expression ? `di y = ${expression}` : ''}`}
      >
        <rect x={PAD.left} y={PAD.top} width={chart.plotWidth} height={chart.plotHeight} className="plot-bg" />
        {chart.yTicks.map((value) => (
          <g key={`y-${value}`}>
            <line
              x1={PAD.left}
              x2={PAD.left + chart.plotWidth}
              y1={chart.scaleY(value)}
              y2={chart.scaleY(value)}
              className="plot-grid"
            />
            <text x={PAD.left - 8} y={chart.scaleY(value) + 4} textAnchor="end" className="plot-tick">
              {formatNumber(value, 2)}
            </text>
          </g>
        ))}
        {chart.xTicks.map((value) => (
          <g key={`x-${value}`}>
            <line
              x1={chart.scaleX(value)}
              x2={chart.scaleX(value)}
              y1={PAD.top}
              y2={PAD.top + chart.plotHeight}
              className="plot-grid"
            />
            <text x={chart.scaleX(value)} y={height - 12} textAnchor="middle" className="plot-tick">
              {formatNumber(value, 2)}
            </text>
          </g>
        ))}
        {chart.zeroX !== null && (
          <line x1={chart.zeroX} x2={chart.zeroX} y1={PAD.top} y2={PAD.top + chart.plotHeight} className="plot-axis" />
        )}
        {chart.zeroY !== null && (
          <line x1={PAD.left} x2={PAD.left + chart.plotWidth} y1={chart.zeroY} y2={chart.zeroY} className="plot-axis" />
        )}
        <path d={chart.path} className="plot-line" fill="none" />
        {xLabel && (
          <text
            x={PAD.left + chart.plotWidth / 2}
            y={height - 4}
            textAnchor="middle"
            className="plot-axis-label"
          >
            {xLabel}
          </text>
        )}
        {yLabel && (
          <text
            x={12}
            y={PAD.top + chart.plotHeight / 2}
            textAnchor="middle"
            transform={`rotate(-90 12 ${PAD.top + chart.plotHeight / 2})`}
            className="plot-axis-label"
          >
            {yLabel}
          </text>
        )}
      </svg>
      {xLabel && yLabel ? (
        <figcaption>
          {yLabel} vs {xLabel}
        </figcaption>
      ) : (
        expression && <figcaption>y = {expression}</figcaption>
      )}
    </figure>
  )
}
