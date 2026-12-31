import { embed, embedWithConfig } from './ollama'
import type { ContextFile } from './types'

export interface TextChunk {
  id: string
  file: string
  text: string
}

export interface RetrievedChunk extends TextChunk {
  score: number
}

export interface ContextIndex {
  chunks: TextChunk[]
  vectors: number[][] | null
  mode: 'semantico' | 'lessicale'
}

export interface EmbedConfig {
  baseUrl: string
  apiKey?: string
}

const STOP = new Set([
  'che', 'cosa', 'come', 'dove', 'quando', 'perche', 'perché', 'quale', 'con',
  'senza', 'questo', 'questa', 'della', 'delle', 'degli', 'del', 'sono', 'anche',
  'per', 'tra', 'fra',
])

const tokenize = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2 && !STOP.has(word))

export function chunkText(text: string, size = 900, overlap = 120): string[] {
  const clean = text.replace(/[ \t]+/g, ' ').trim()
  if (!clean) return []
  if (clean.length <= size) return [clean]

  const chunks: string[] = []
  let start = 0
  while (start < clean.length) {
    const end = Math.min(clean.length, start + size)
    let cut = end
    if (end < clean.length) {
      const window = clean.slice(start, end)
      const breakAt = Math.max(window.lastIndexOf('\n'), window.lastIndexOf('. '))
      if (breakAt > size * 0.55) cut = start + breakAt + 1
    }
    chunks.push(clean.slice(start, cut).trim())
    if (cut >= clean.length) break
    start = Math.max(0, cut - overlap)
  }
  return chunks.filter(Boolean)
}

export async function buildContextIndex(files: ContextFile[], signal?: AbortSignal, embedConfig?: EmbedConfig): Promise<ContextIndex> {
  const chunks = files.flatMap((file) =>
    chunkText(file.text).map((text, index) => ({
      id: `${file.name}-${index}`,
      file: file.name,
      text,
    })),
  )

  const vectors = embedConfig?.baseUrl
    ? await embedWithConfig(embedConfig, chunks.map((chunk) => chunk.text), signal)
    : await embed(chunks.map((chunk) => chunk.text), signal)
  return { chunks, vectors, mode: vectors ? 'semantico' : 'lessicale' }
}

function dot(a: number[], b: number[]): number {
  let sum = 0
  for (let i = 0; i < a.length && i < b.length; i++) sum += a[i] * b[i]
  return sum
}

function lexicalScore(query: string, text: string): number {
  const terms = tokenize(query)
  if (!terms.length) return 0
  const hay = text.toLowerCase()
  let score = 0
  for (const term of terms) {
    let at = 0
    while (at < hay.length) {
      const found = hay.indexOf(term, at)
      if (found === -1) break
      score += 1
      at = found + term.length
    }
  }
  return score / Math.sqrt(text.length || 1)
}

export async function retrieve(
  index: ContextIndex,
  query: string,
  topK = 6,
  signal?: AbortSignal,
  embedConfig?: EmbedConfig,
): Promise<RetrievedChunk[]> {
  if (!index.chunks.length) return []

  if (index.vectors && index.vectors.length === index.chunks.length) {
    const queryVector = embedConfig?.baseUrl
      ? await embedWithConfig(embedConfig, [query], signal)
      : await embed([query], signal)
    if (queryVector?.[0]) {
      const q = queryVector[0]
      return index.chunks
        .map((chunk, i) => ({ ...chunk, score: dot(q, index.vectors![i] ?? []) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, topK)
        .filter((chunk) => chunk.score > 0)
    }
  }

  return index.chunks
    .map((chunk) => ({ ...chunk, score: lexicalScore(query, chunk.text) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .filter((chunk) => chunk.score > 0)
}

export function formatRetrieved(chunks: RetrievedChunk[]): string {
  if (!chunks.length) return ''
  return chunks
    .map(
      (chunk, index) =>
        `[Fonte ${index + 1} | ${chunk.file} | score ${chunk.score.toFixed(3)}]\n${chunk.text}`,
    )
    .join('\n\n---\n\n')
}

export function sourceLabel(file: string): string {
  const clean = file.replace(/\s*\(p\.\s*\d+(?:-\d+)?\)\s*$/i, '').trim()
  const parts = clean.split('.')
  if (parts.length <= 2) return clean
  return parts.slice(-2).join('.')
}

export function sourcePage(file: string): number | null {
  const match = file.match(/\(p\.\s*(\d+)(?:-\d+)?\)\s*$/i)
  return match ? Number(match[1]) : null
}
