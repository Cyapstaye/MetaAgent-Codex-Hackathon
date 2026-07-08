import { clipboard } from 'electron'

/**
 * Clipboard-based text injection (§3): pasting instead of typing avoids
 * multiline/IME/Korean issues and — critically — newlines never travel as
 * Enter keystrokes, so Enter-send harnesses don't fire early.
 */
export function writeClipboard(text: string): void {
  clipboard.writeText(text)
}

export function readClipboard(): string {
  return clipboard.readText()
}
