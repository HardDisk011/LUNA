import { embed } from './ollama'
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
    let end = Math.min(start + size, clean.length)
    if (end < clean.length) {
      const cut = clean.lastIndexOf(' ', end)
      if (cut > start + size / 2) end = cut
    }
    const piece = clean.slice(start, end).trim()
    if (piece) chunks.push(piece)
    if (end >= clean.length) break
    start = Math.max(start + 1, end - overlap)
  }
  return chunks
}

export async function buildContextIndex(files: ContextFile[], signal?: AbortSignal): Promise<ContextIndex> {
  const chunks = files.flatMap((file) =>
    chunkText(file.text).map((text, index) => ({
      id: `${file.name}:${index}`,
      file: file.name,
      text,
    })),
  )

  if (!chunks.length) return { chunks, vectors: null, mode: 'lessicale' }
  const vectors = await embed(chunks.map((chunk) => chunk.text), signal)
  if (!vectors || vectors.length !== chunks.length) {
    return { chunks, vectors: null, mode: 'lessicale' }
  }
  return { chunks, vectors, mode: 'semantico' }
}

const cosine = (a: number[], b: number[]) => {
  const length = Math.min(a.length, b.length)
  let dot = 0
  let normA = 0
  let normB = 0
  for (let index = 0; index < length; index += 1) {
    dot += a[index] * b[index]
    normA += a[index] * a[index]
    normB += b[index] * b[index]
  }
  return normA && normB ? dot / (Math.sqrt(normA) * Math.sqrt(normB)) : 0
}

const lexicalScore = (chunk: TextChunk, query: string[], all: TextChunk[]) => {
  const words = tokenize(chunk.text)
  if (!words.length || !query.length) return 0
  const counts = new Map<string, number>()
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1)

  let score = 0
  for (const word of query) {
    const frequency = counts.get(word) ?? 0
    if (!frequency) continue
    const documents = all.filter((item) => item.text.toLowerCase().includes(word)).length
    score += (1 + Math.log(frequency)) * Math.log(1 + all.length / (1 + documents))
  }
  return score + (chunk.text.toLowerCase().includes(query.join(' ')) ? 2 : 0)
}

export async function retrieve(
  index: ContextIndex,
  query: string,
  limit = 6,
  signal?: AbortSignal,
): Promise<RetrievedChunk[]> {
  if (!index.chunks.length) return []

  if (index.vectors) {
    const queryVector = await embed([query], signal)
    if (queryVector?.[0]) {
      return index.chunks
        .map((chunk, position) => ({
          ...chunk,
          score: cosine(queryVector[0], index.vectors![position]),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
    }
  }

  const words = tokenize(query)
  return index.chunks
    .map((chunk) => ({ ...chunk, score: lexicalScore(chunk, words, index.chunks) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}

export function formatRetrieved(chunks: RetrievedChunk[], maxChars = 6500): string {
  let output = ''
  for (const chunk of chunks) {
    const block = `[${chunk.file}] ${chunk.text}\n\n`
    if (output.length + block.length > maxChars) break
    output += block
  }
  return output.trim()
}

export function sourceLabel(text: string): string | null {
  const match = text.match(/\[pag\. (\d+)\]/i)
  return match ? `pag. ${match[1]}` : null
}

export function sourcePage(text: string): number | undefined {
  const match = text.match(/\[pag\. (\d+)\]/i)
  return match ? Number(match[1]) : undefined
}
