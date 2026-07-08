import { execFile } from 'child_process'
import { existsSync } from 'fs'

const TIMEOUT_MS = 5000

// GUI-launched Electron doesn't inherit the shell PATH, so resolve explicitly.
const CLICLICK_CANDIDATES = ['/opt/homebrew/bin/cliclick', '/usr/local/bin/cliclick', 'cliclick']

export function cliclickPath(): string {
  for (const p of CLICLICK_CANDIDATES) {
    if (p === 'cliclick' || existsSync(p)) return p
  }
  return 'cliclick'
}

export class AutomationError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown
  ) {
    super(message)
    this.name = 'AutomationError'
  }
}

export function execFileWrapped(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: TIMEOUT_MS }, (err, stdout, stderr) => {
      if (err) {
        reject(
          new AutomationError(`${cmd} ${args.join(' ')} failed: ${stderr || err.message}`, err)
        )
      } else {
        resolve(stdout)
      }
    })
  })
}

/**
 * cliclick wrappers. Coordinates are macOS global points — identical across
 * cliclick, Electron DIP, and `screencapture -R` (§3), so no conversion anywhere.
 * cliclick treats a bare leading `-` as a RELATIVE move; absolute negative
 * coordinates (displays left/above the primary) need the `=` prefix, e.g.
 * `c:=-1200,100`.
 */

function coordPair(x: number, y: number): string {
  const rx = Math.round(x)
  const ry = Math.round(y)
  return rx < 0 || ry < 0 ? `=${rx},${ry}` : `${rx},${ry}`
}

export async function cliclickClick(x: number, y: number): Promise<void> {
  await execFileWrapped(cliclickPath(), [`c:${coordPair(x, y)}`])
}

export async function cliclickDoubleClick(x: number, y: number): Promise<void> {
  await execFileWrapped(cliclickPath(), [`dc:${coordPair(x, y)}`])
}

export async function cliclickCursorPos(): Promise<{ x: number; y: number }> {
  const out = await execFileWrapped(cliclickPath(), ['p'])
  const m = out.trim().match(/(-?\d+),(-?\d+)/)
  if (!m) throw new AutomationError(`unexpected cliclick p output: ${out}`)
  return { x: parseInt(m[1], 10), y: parseInt(m[2], 10) }
}
