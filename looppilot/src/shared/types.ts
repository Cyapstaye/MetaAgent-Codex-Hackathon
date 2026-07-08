import type { Mapping, RunState } from './schemas'

// Cross-process payload types that are not persisted (no zod needed).

export interface Settings {
  /** Never leaves the main process except as hasApiKey. */
  model: string
  redactLogs: boolean
}

export interface SettingsView {
  model: string
  hasApiKey: boolean
  apiKeySource: 'environment' | 'saved' | 'none'
  redactLogs: boolean
}

export interface PreflightStatus {
  cliclickInstalled: boolean
  accessibilityGranted: boolean
  screenRecordingGranted: boolean
  apiKeySet: boolean
  ok: boolean
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatDeltaPayload {
  turnId: string
  delta: string
}

export interface ChatDonePayload {
  turnId: string
  fullText: string
  error?: string
}

export type MappingStepPayload =
  | { kind: 'composer'; x: number; y: number }
  | { kind: 'send'; x: number; y: number }
  | { kind: 'output'; x: number; y: number; w: number; h: number }

export interface MappingDonePayload {
  mapping: Mapping
  /** base64 png crops (~240x160pt) around each mapped target, for the verify card */
  verifyCrops: {
    composer: string
    send: string | null
    output: string
  }
}

export type AutomationTestRequest =
  | { kind: 'click'; x: number; y: number }
  | { kind: 'paste'; text: string }
  | { kind: 'pressEnter' }
  | { kind: 'selectAllAndDelete' }
  | { kind: 'captureRegion'; x: number; y: number; w: number; h: number }
  | { kind: 'cursorPos' }

export interface AutomationTestResult {
  ok: boolean
  error?: string
  /** base64 png for captureRegion */
  imageBase64?: string
  cursor?: { x: number; y: number }
}

export interface RunStartOptions {
  dryRun: boolean
  semiAuto: boolean
}

export interface RunEventPayload {
  state: RunState
}

export interface DisplayInfo {
  id: number
  label: string
  bounds: { x: number; y: number; width: number; height: number }
  primary: boolean
}
