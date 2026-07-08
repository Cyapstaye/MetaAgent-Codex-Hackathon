import { describe, it, expect } from 'vitest'
import { PNG } from 'pngjs'
import { diffRatio, waitForStability } from './stability'

function png(fill: number, w = 20, h = 20): Buffer {
  const img = new PNG({ width: w, height: h })
  img.data.fill(fill)
  return PNG.sync.write(img)
}

const strategy = {
  type: 'hybrid' as const,
  pollMs: 10,
  stabilitySeconds: 0.05,
  minWaitSeconds: 0,
  timeoutSeconds: 0.5
}

describe('diffRatio', () => {
  it('is 0 for identical images and ~1 for inverted ones', () => {
    expect(diffRatio(png(255), png(255))).toBe(0)
    expect(diffRatio(png(255), png(0))).toBeGreaterThan(0.9)
  })

  it('treats dimension mismatch as fully changed', () => {
    expect(diffRatio(png(255, 20, 20), png(255, 10, 10))).toBe(1)
  })
})

describe('waitForStability', () => {
  it('returns timeout when the output never changes (response never started)', async () => {
    const { result } = await waitForStability({
      rect: { x: 0, y: 0, w: 20, h: 20 },
      strategy,
      baseline: png(255),
      capture: async () => png(255),
      isAborted: () => false,
      isInterrupted: () => false
    })
    expect(result).toBe('timeout')
  })

  it('returns stable only after a change is observed and then settles', async () => {
    let call = 0
    const { result } = await waitForStability({
      rect: { x: 0, y: 0, w: 20, h: 20 },
      strategy,
      baseline: png(255),
      capture: async () => {
        call += 1
        // polls 1-2: still the baseline; poll 3: response appears; then settled
        return call < 3 ? png(255) : png(0)
      },
      isAborted: () => false,
      isInterrupted: () => false
    })
    expect(result).toBe('stable')
    expect(call).toBeGreaterThanOrEqual(4) // needed unchanged polls after the change
  })

  it('keeps counting as changed while streaming continues, then settles', async () => {
    let call = 0
    const { result } = await waitForStability({
      rect: { x: 0, y: 0, w: 20, h: 20 },
      strategy,
      baseline: png(255),
      capture: async () => {
        call += 1
        // streaming: a different frame each poll for 5 polls, then frozen
        return call <= 5 ? png(50 * call - 40) : png(220)
      },
      isAborted: () => false,
      isInterrupted: () => false
    })
    expect(result).toBe('stable')
  })

  it('aborts immediately when the kill switch fires', async () => {
    const { result } = await waitForStability({
      rect: { x: 0, y: 0, w: 20, h: 20 },
      strategy,
      baseline: png(255),
      capture: async () => png(255),
      isAborted: () => true,
      isInterrupted: () => false
    })
    expect(result).toBe('aborted')
  })
})
