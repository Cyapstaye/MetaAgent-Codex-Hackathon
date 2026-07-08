// Selectable OpenAI models — single source for the Settings dropdown (renderer)
// and settings validation (main).

export const DEFAULT_MODEL = 'gpt-5.5'

export const MODEL_OPTIONS: { id: string; label: string }[] = [
  { id: 'gpt-5.5', label: 'GPT-5.5' },
  { id: 'gpt-5.1', label: 'GPT-5.1' },
  { id: 'gpt-5', label: 'GPT-5' },
  { id: 'gpt-5-mini', label: 'GPT-5 mini' }
]

export function isKnownModel(id: unknown): id is string {
  return typeof id === 'string' && MODEL_OPTIONS.some((m) => m.id === id)
}
