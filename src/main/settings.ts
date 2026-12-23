/**
 * Local app settings (API keys, STT config). Stored in Electron's userData
 * dir, OUTSIDE the git repo -- never committed, never logged.
 */
import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export interface AppSettings {
  geminiApiKey: string
  sttModel: string
}

const DEFAULTS: AppSettings = {
  geminiApiKey: '',
  sttModel: 'gemini-transcribe-live-1'
}

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

export function loadSettings(): AppSettings {
  try {
    const raw = readFileSync(settingsPath(), 'utf-8')
    return { ...DEFAULTS, ...JSON.parse(raw) }
  } catch {
    return { ...DEFAULTS }
  }
}

export function saveSettings(partial: Partial<AppSettings>): AppSettings {
  const merged = { ...loadSettings(), ...partial }
  const dir = dirname(settingsPath())
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  writeFileSync(settingsPath(), JSON.stringify(merged, null, 2), 'utf-8')
  return merged
}

/** Status only -- the raw API key never needs to leave the main process. */
export function settingsStatus(): { sttModel: string; hasApiKey: boolean } {
  const s = loadSettings()
  return { sttModel: s.sttModel, hasApiKey: Boolean(s.geminiApiKey) }
}
