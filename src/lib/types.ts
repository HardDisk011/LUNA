import type { ToolRun } from './tools'
import type { CitationCheck } from './verify'

export type Role = 'user' | 'assistant'

export interface ChatStats {
  promptTokens: number
  generatedTokens: number
  evalDuration: number
  promptEvalDuration: number
  totalDuration: number
  doneReason?: string
}

export interface SourceRef {
  label: string
  text: string
  file?: string
  page?: number
}

export interface ChatMessage {
  id: string
  role: Role
  content: string
  time: string
  latencyMs?: number
  stats?: ChatStats
  model?: string
  sources?: SourceRef[]
  thinking?: string
  files?: string[]
  images?: string[]
  imageData?: string[]
  toolRuns?: ToolRun[]
  citationCheck?: CitationCheck
}

export interface ContextFile {
  name: string
  text: string
  source?: Blob
}

export interface ContextImage {
  name: string
  base64: string
  text?: string
}

export interface Artifact {
  kind: 'code' | 'mermaid' | 'table' | 'source' | 'pdf'
  language?: string
  content: string
  file?: string
  page?: number
}

export interface BenchmarkResult {
  model: string
  tokensPerSecond: number
  latencyMs: number
  totalMs: number
  at: number
}

export interface RequestSnapshot {
  system: string
  reference: string
  messages: { role: string; content: string; images: number }[]
  trimmed: number
  estimatedTokens: number
  deepReasoning: boolean
}

export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`

export const timestamp = () =>
  new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
