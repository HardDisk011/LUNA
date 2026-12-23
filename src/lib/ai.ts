import { completeByok, streamByok, type ByokConfig } from './byok'
import { completeOnce, streamChat, type ChatRequest, type CompletionResult, type StreamResult } from './ollama'
import type { ChatSettings } from './settings'

export function byokConfig(settings: ChatSettings, modelOverride?: string): ByokConfig {
  return {
    baseUrl: settings.byokBaseUrl,
    apiKey: settings.byokApiKey,
    model: modelOverride || settings.byokModel || 'gpt-4o-mini',
  }
}

export function isByok(settings: ChatSettings): boolean {
  return settings.provider === 'byok'
}

export async function streamAI(
  settings: ChatSettings,
  request: ChatRequest,
  modelOverride?: string,
): Promise<StreamResult> {
  if (isByok(settings)) {
    return streamByok(byokConfig(settings, modelOverride || request.model), {
      ...request,
      model: modelOverride || settings.byokModel || request.model,
    })
  }
  return streamChat(request)
}

export async function completeAI(
  settings: ChatSettings,
  request: ChatRequest,
  modelOverride?: string,
): Promise<CompletionResult> {
  if (isByok(settings)) {
    return completeByok(byokConfig(settings, modelOverride || request.model), {
      ...request,
      model: modelOverride || settings.byokModel || request.model,
    })
  }
  return completeOnce(request)
}
