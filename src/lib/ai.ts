import { completeByok, streamByok, type ByokConfig } from './byok'
import { completeOnce, streamChat, type ChatRequest, type CompletionResult, type StreamResult } from './ollama'
import { selfhostedConfig } from './selfhosted'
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

export function isRemoteProvider(settings: ChatSettings): boolean {
  return settings.provider === 'byok' || settings.provider === 'selfhosted'
}

function remoteConfig(settings: ChatSettings, modelOverride?: string): ByokConfig {
  return settings.provider === 'selfhosted'
    ? selfhostedConfig(settings, modelOverride)
    : byokConfig(settings, modelOverride)
}

export async function streamAI(
  settings: ChatSettings,
  request: ChatRequest,
  modelOverride?: string,
): Promise<StreamResult> {
  if (isRemoteProvider(settings)) {
    return streamByok(remoteConfig(settings, modelOverride || request.model), {
      ...request,
      model: modelOverride || request.model,
    })
  }
  return streamChat(request)
}

export async function completeAI(
  settings: ChatSettings,
  request: ChatRequest,
  modelOverride?: string,
): Promise<CompletionResult> {
  if (isRemoteProvider(settings)) {
    return completeByok(remoteConfig(settings, modelOverride || request.model), {
      ...request,
      model: modelOverride || request.model,
    })
  }
  return completeOnce(request)
}
