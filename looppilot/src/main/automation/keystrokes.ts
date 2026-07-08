import { execFileWrapped } from './cliclick'

/**
 * Modifier-combo keystrokes via osascript + System Events.
 *
 * cliclick's `t:` types unicode characters, which do NOT carry a keyCode; with a
 * modifier held down (⌘V, ⌘A) many browser/Electron harnesses fail to recognize
 * the shortcut. System Events `key code … using …` posts real keycodes, so the
 * target app sees a genuine ⌘V / ⌘A / Return. Mouse actions stay on cliclick.
 *
 * macOS virtual key codes: a = 0, v = 9, delete(backspace) = 51, return = 36.
 * Requires Automation permission for System Events (granted on first use).
 */

const KEY_A = 0
const KEY_V = 9
const KEY_DELETE = 51
const KEY_RETURN = 36

function osascript(lines: string[]): Promise<string> {
  const args: string[] = []
  for (const line of lines) {
    args.push('-e', line)
  }
  return execFileWrapped('/usr/bin/osascript', args)
}

/** ⌘V — text itself travels via the clipboard, this only fires the paste shortcut. */
export async function osaPaste(): Promise<void> {
  await osascript([`tell application "System Events" to key code ${KEY_V} using command down`])
}

/** ⌘A then Delete — clear the composer before pasting. */
export async function osaSelectAllAndDelete(): Promise<void> {
  await osascript([
    `tell application "System Events"`,
    `  key code ${KEY_A} using command down`,
    `  key code ${KEY_DELETE}`,
    `end tell`
  ])
}

/** Return — submit for Enter-send harnesses. */
export async function osaPressReturn(): Promise<void> {
  await osascript([`tell application "System Events" to key code ${KEY_RETURN}`])
}
