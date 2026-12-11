import { completeOnce } from './ollama'
import type { BenchmarkResult } from './types'

const PROMPT = 'Spiegami cos’è la gravità in due frasi semplici.'

export async function runBenchmark(model: string, signal?: AbortSignal): Promise<BenchmarkResult> {
  const response = await completeOnce({
    model,
    system: 'Rispondi in italiano, in massimo due frasi. Non usare Markdown.',
    messages: [{ role: 'user', content: PROMPT }],
    options: { temperature: 0.2, num_predict: 48, keep_alive: '5m' },
    signal,
  })

  const seconds = response.evalDuration / 1e9
  return {
    model,
    tokensPerSecond:
      seconds > 0 ? Math.round((response.evalCount / seconds) * 10) / 10 : 0,
    latencyMs: Math.round(Math.max(0, response.totalDuration - response.evalDuration) / 1e6),
    totalMs: Math.round(response.totalDuration / 1e6),
    at: Date.now(),
  }
}
