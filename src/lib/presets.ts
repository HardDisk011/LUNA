import type { SlashCommand } from './commands'

export interface PromptPreset {
  id: string
  name: string
  prompt: string
  temperature: number
}

const KEY = 'luna-prompt-presets-v1'

export function loadPresets(): PromptPreset[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as PromptPreset[]
    return Array.isArray(parsed)
      ? parsed.filter(
          (preset) =>
            preset && typeof preset.id === 'string' && typeof preset.name === 'string' && typeof preset.prompt === 'string',
        )
      : []
  } catch {
    return []
  }
}

export function savePresets(presets: PromptPreset[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(presets))
  } catch {
    return
  }
}

const slug = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'preset'

export function presetCommands(presets: PromptPreset[]): SlashCommand[] {
  const used = new Set<string>()
  return presets.map((preset) => {
    let command = `/${slug(preset.name)}`
    let suffix = 2
    while (used.has(command)) {
      command = `/${slug(preset.name)}-${suffix}`
      suffix += 1
    }
    used.add(command)
    return {
      command,
      label: preset.name,
      description: `Preset salvato · ${preset.prompt.slice(0, 48)}`,
      prompt: preset.prompt.endsWith(' ') ? preset.prompt : `${preset.prompt} `,
    }
  })
}
