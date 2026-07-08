import { app } from 'electron'
import { mkdirSync, readFileSync, rmSync } from 'fs'
import { join, dirname } from 'path'
import { randomUUID } from 'crypto'
import { execFileWrapped, AutomationError } from './cliclick'
import type { Rect } from '../../shared/schemas'

/**
 * Region capture via `screencapture -R x,y,w,h -x` (§3). The -R rect is in
 * global points; the produced PNG is 2x pixels on Retina, which is fine for
 * vision input and pixel-diffing (both sides are 2x).
 */
export async function captureRegion(rect: Rect): Promise<Buffer> {
  const tmp = join(app.getPath('temp'), `looppilot-cap-${randomUUID()}.png`)
  mkdirSync(dirname(tmp), { recursive: true })
  const r = `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.w)},${Math.round(rect.h)}`
  try {
    await execFileWrapped('screencapture', ['-R', r, '-x', '-t', 'png', tmp])
    return readFileSync(tmp)
  } catch (err) {
    if (err instanceof AutomationError) throw err
    throw new AutomationError(`captureRegion failed: ${err instanceof Error ? err.message : err}`)
  } finally {
    try {
      rmSync(tmp, { force: true })
    } catch {
      /* ignore */
    }
  }
}

export async function captureRegionBase64(rect: Rect): Promise<string> {
  return (await captureRegion(rect)).toString('base64')
}
