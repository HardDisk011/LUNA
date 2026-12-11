import type { ChatMessage } from './types'

export const estimateTokens = (text: string) => Math.max(1, Math.ceil(text.length / 4))

const messageCost = (message: ChatMessage) =>
  estimateTokens(message.content) + (message.imageData?.length ?? 0) * 256

export function trimHistory(history: ChatMessage[], maxTokens: number, reserved: number) {
  const budget = Math.max(256, maxTokens - reserved)
  const kept: ChatMessage[] = []
  let total = 0

  for (let index = history.length - 1; index >= 0; index -= 1) {
    const message = history[index]
    const cost = messageCost(message)
    if (total + cost > budget && kept.length) break
    total += cost
    kept.push(message)
  }

  kept.reverse()
  return { history: kept, removed: history.length - kept.length }
}
