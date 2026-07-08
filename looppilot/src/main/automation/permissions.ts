import { systemPreferences } from 'electron'
import { execFile } from 'child_process'
import { getSettingsView } from '../store/settings'
import { cliclickPath } from './cliclick'
import type { PreflightStatus } from '../../shared/types'

/** True if the resolved cliclick binary actually executes. */
function cliclickWorks(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(cliclickPath(), ['p'], { timeout: 3000 }, (err) => resolve(!err))
  })
}

export async function preflightCheck(): Promise<PreflightStatus> {
  const cliclickInstalled = await cliclickWorks()
  const accessibilityGranted = systemPreferences.isTrustedAccessibilityClient(false)
  const screenRecordingGranted = systemPreferences.getMediaAccessStatus('screen') === 'granted'
  const apiKeySet = getSettingsView().hasApiKey
  return {
    cliclickInstalled,
    accessibilityGranted,
    screenRecordingGranted,
    apiKeySet,
    ok: cliclickInstalled && accessibilityGranted && screenRecordingGranted && apiKeySet
  }
}
