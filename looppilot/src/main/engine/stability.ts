import { PNG } from 'pngjs'
import pixelmatch from 'pixelmatch'
import type { Rect, WaitStrategy } from '../../shared/schemas'

/** Change-pixel ratio below this is treated as "no change" — absorbs CLI
 *  spinners / blinking cursors (§7 risk register). */
const CHANGE_RATIO_THRESHOLD = 0.005

export function diffRatio(a: Buffer, b: Buffer): number {
  const pa = PNG.sync.read(a)
  const pb = PNG.sync.read(b)
  if (pa.width !== pb.width || pa.height !== pb.height) return 1 // treat as fully changed
  const changed = pixelmatch(pa.data, pb.data, undefined, pa.width, pa.height, {
    threshold: 0.1
  })
  return changed / (pa.width * pa.height)
}

export interface WaitDeps {
  rect: Rect
  strategy: WaitStrategy
  /** baseline captured in PREPARE, before injection — lets us detect a response
   *  that started before the first poll */
  baseline: Buffer
  capture: (rect: Rect) => Promise<Buffer>
  isAborted: () => boolean
  /** returns true if the loop should stop waiting for external reasons (stop/pause) */
  isInterrupted: () => boolean
}

export type StabilityResult = 'stable' | 'timeout' | 'aborted' | 'interrupted'

/**
 * §Ch6 WAIT: poll the output region every pollMs. Stability counting starts
 * only after at least one change has been observed post-send (never before
 * minWaitSeconds), and requires stabilitySeconds of continuous no-change.
 */
export async function waitForStability(deps: WaitDeps): Promise<{
  result: StabilityResult
  lastCapture: Buffer
}> {
  const { strategy, rect, capture } = deps
  const start = Date.now()
  let prev = deps.baseline
  let lastCapture = deps.baseline
  let changeObserved = false
  let stableSince: number | null = null

  for (;;) {
    if (deps.isAborted()) return { result: 'aborted', lastCapture }
    if (deps.isInterrupted()) return { result: 'interrupted', lastCapture }

    const elapsed = (Date.now() - start) / 1000
    if (elapsed > strategy.timeoutSeconds) return { result: 'timeout', lastCapture }

    // chunked sleep so the kill switch takes effect within ~100ms (§DoD 2)
    const sleepUntil = Date.now() + strategy.pollMs
    while (Date.now() < sleepUntil) {
      if (deps.isAborted()) return { result: 'aborted', lastCapture }
      if (deps.isInterrupted()) return { result: 'interrupted', lastCapture }
      await new Promise((r) => setTimeout(r, Math.min(100, sleepUntil - Date.now())))
    }

    let current: Buffer
    try {
      current = await capture(rect)
    } catch {
      // transient capture failure — skip this poll rather than mis-judging
      continue
    }
    lastCapture = current

    let ratio: number
    try {
      ratio = diffRatio(prev, current)
    } catch {
      prev = current
      continue
    }
    prev = current

    const changed = ratio > CHANGE_RATIO_THRESHOLD
    if (changed) {
      changeObserved = true
      stableSince = null
      continue
    }

    // unchanged this poll
    if (!changeObserved) continue // response has not started yet — never judge
    if ((Date.now() - start) / 1000 < strategy.minWaitSeconds) continue
    stableSince ??= Date.now()
    if ((Date.now() - stableSince) / 1000 >= strategy.stabilitySeconds) {
      return { result: 'stable', lastCapture }
    }
  }
}
