import { diffRatio } from './stability'
import type { Mapping, Point, Rect } from '../../shared/schemas'
import type { AutomationAdapter } from '../automation/adapter'

const ANCHOR = 60
/** Advisory drift threshold (§Ch6) — generous because composer content varies. */
const DRIFT_THRESHOLD = 0.25

function centeredRect(pt: Point, size: number): Rect {
  return { x: Math.round(pt.x - size / 2), y: Math.round(pt.y - size / 2), w: size, h: size }
}

/**
 * Re-capture the send anchor (falls back to composer anchor) and compare with
 * the stored one. Returns true when the window has probably moved.
 */
export async function checkDrift(mapping: Mapping, adapter: AutomationAdapter): Promise<boolean> {
  const stored = mapping.anchors.send ?? mapping.anchors.composer
  const point = mapping.sendPoint ?? mapping.composerPoint
  if (!stored) return false
  try {
    const now = await adapter.captureRegion(centeredRect(point, ANCHOR))
    const ratio = diffRatio(Buffer.from(stored, 'base64'), now)
    return ratio > DRIFT_THRESHOLD
  } catch {
    // capture failure is handled elsewhere; drift check is advisory only
    return false
  }
}
