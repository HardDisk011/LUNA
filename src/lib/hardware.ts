import type { BenchmarkResult } from './types'

export type ModelTier = 'light' | 'medium' | 'heavy'

export interface ModelOption {
  name: string
  label: string
  tier: ModelTier
  note: string
}

export const MODEL_CATALOG: ModelOption[] = [
  { name: 'qwen3.5:9b', label: 'qwen3.5 9B', tier: 'heavy', note: 'Massima qualità, da 16 GB RAM' },
  { name: 'qwen3:8b', label: 'qwen3 8B', tier: 'medium', note: 'Equilibrio qualità/velocità' },
  { name: 'deepseek-r1:8b', label: 'deepseek-r1 8B', tier: 'medium', note: 'Ragionamento strutturato' },
  { name: 'qwen2.5:3b', label: 'qwen2.5 3B', tier: 'light', note: 'Leggero e reattivo' },
  { name: 'qwen2.5:1.5b', label: 'qwen2.5 1.5B', tier: 'light', note: 'Minimo consumo, qualità ridotta' },
]

export interface MachineProfile {
  cores: number
  memoryGb: number | null
  tier: ModelTier
  summary: string
}

export function detectMachine(): MachineProfile {
  const cores = navigator.hardwareConcurrency || 4
  const memoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null
  const tier: ModelTier =
    cores >= 8 && (memoryGb === null || memoryGb >= 8)
      ? 'heavy'
      : cores >= 4 && (memoryGb === null || memoryGb >= 4)
        ? 'medium'
        : 'light'
  return {
    cores,
    memoryGb,
    tier,
    summary: `${cores} CPU${memoryGb ? ` · circa ${memoryGb} GB RAM` : ' · RAM non rilevata'}`,
  }
}

export function recommendedModel(profile: MachineProfile): ModelOption {
  return MODEL_CATALOG.find((model) => model.tier === profile.tier) ?? MODEL_CATALOG[0]
}

export function recommendedFromBenchmark(
  results: BenchmarkResult[],
  installed: Set<string>,
): ModelOption | null {
  const fastest = results
    .filter((result) => installed.has(result.model) && result.tokensPerSecond > 0)
    .sort((a, b) => b.tokensPerSecond - a.tokensPerSecond)[0]
  if (!fastest) return null
  return (
    MODEL_CATALOG.find((model) => model.name === fastest.model) ?? {
      name: fastest.model,
      label: fastest.model,
      tier: 'medium',
      note: 'Modello misurato come più veloce',
    }
  )
}
