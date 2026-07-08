import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs'
import { join, dirname } from 'path'
import type { SettingsView } from '../../shared/types'
import { DEFAULT_MODEL, isKnownModel } from '../../shared/models'

interface SettingsFile {
  model: string
  redactLogs: boolean
  /** base64 of safeStorage-encrypted key; plaintext never touches disk */
  encryptedApiKey: string | null
}

let cache: SettingsFile | null = null

type ApiKeySource = SettingsView['apiKeySource']

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

function load(): SettingsFile {
  if (cache) return cache
  try {
    if (existsSync(settingsPath())) {
      const raw = JSON.parse(readFileSync(settingsPath(), 'utf-8'))
      cache = {
        model: isKnownModel(raw.model) ? raw.model : DEFAULT_MODEL,
        redactLogs: Boolean(raw.redactLogs),
        encryptedApiKey: typeof raw.encryptedApiKey === 'string' ? raw.encryptedApiKey : null
      }
      return cache
    }
  } catch {
    // corrupt settings file — fall through to defaults
  }
  cache = { model: DEFAULT_MODEL, redactLogs: false, encryptedApiKey: null }
  return cache
}

function persist(): void {
  const p = settingsPath()
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, JSON.stringify(load(), null, 2))
}

export function getApiKey(): string | null {
  const envKey = process.env.OPENAI_API_KEY?.trim()
  if (envKey) return envKey

  const s = load()
  if (!s.encryptedApiKey) return null
  try {
    return safeStorage.decryptString(Buffer.from(s.encryptedApiKey, 'base64'))
  } catch {
    return null
  }
}

export function getModel(): string {
  return load().model
}

export function getRedactLogs(): boolean {
  return load().redactLogs
}

export function getApiKeySource(): ApiKeySource {
  if (process.env.OPENAI_API_KEY?.trim()) return 'environment'
  return load().encryptedApiKey ? 'saved' : 'none'
}

export function getSettingsView(): SettingsView {
  const s = load()
  const apiKeySource = getApiKeySource()
  return {
    model: s.model,
    hasApiKey: apiKeySource !== 'none',
    apiKeySource,
    redactLogs: s.redactLogs
  }
}

export function setSettings(patch: {
  apiKey?: string
  model?: string
  redactLogs?: boolean
}): SettingsView {
  const s = load()
  if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('safeStorage encryption unavailable on this system')
    }
    s.encryptedApiKey = safeStorage.encryptString(patch.apiKey.trim()).toString('base64')
  }
  if (isKnownModel(patch.model)) s.model = patch.model
  if (typeof patch.redactLogs === 'boolean') s.redactLogs = patch.redactLogs
  persist()
  return getSettingsView()
}
