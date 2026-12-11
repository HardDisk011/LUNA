import type { BenchmarkResult, ChatMessage } from './types'

const escapeCsv = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`

export function downloadMetrics(
  messages: ChatMessage[],
  benchmarks: BenchmarkResult[],
  format: 'csv' | 'json',
): void {
  const assistant = messages.filter((message) => message.role === 'assistant' && message.stats)

  let content: string
  let mime: string
  let extension: string

  if (format === 'json') {
    content = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        messages: assistant.map((message) => ({
          id: message.id,
          time: message.time,
          model: message.model ?? '—',
          stats: message.stats,
          preview: message.content.slice(0, 300),
        })),
        benchmarks,
      },
      null,
      2,
    )
    mime = 'application/json'
    extension = 'json'
  } else {
    const header = ['timestamp', 'modello', 'prompt_token', 'token_generati', 'tok_s', 'ttft_ms', 'totale_ms', 'motivo']
    const rows = assistant.map((message) => {
      const stats = message.stats!
      const seconds = stats.evalDuration / 1e9
      return [
        message.time,
        message.model ?? '—',
        stats.promptTokens,
        stats.generatedTokens,
        seconds > 0 ? (stats.generatedTokens / seconds).toFixed(1) : '0',
        Math.round(stats.promptEvalDuration / 1e6),
        Math.round(stats.totalDuration / 1e6),
        stats.doneReason ?? 'stop',
      ]
        .map(escapeCsv)
        .join(',')
    })
    content = [header.map(escapeCsv).join(','), ...rows].join('\n')
    mime = 'text/csv'
    extension = 'csv'
  }

  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `luna-metriche-${new Date().toISOString().slice(0, 10)}.${extension}`
  anchor.click()
  URL.revokeObjectURL(url)
}
