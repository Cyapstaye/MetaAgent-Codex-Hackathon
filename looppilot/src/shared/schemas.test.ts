import { describe, it, expect } from 'vitest'
import {
  LoopSpecSchema,
  MappingSchema,
  DecisionSchema,
  RunStateSchema,
  SavedLoopSchema,
  emptyLoopSpec,
  specReadyFieldsFilled
} from './schemas'

describe('LoopSpecSchema', () => {
  it('parses the normative example from the plan (§4.1)', () => {
    const result = LoopSpecSchema.safeParse({
      version: 1,
      title: 'Fix loop until tests are green',
      objective: 'Make every failing test in repo X pass',
      harness: {
        name: 'Claude Code (iTerm)',
        type: 'CLI',
        sendMethod: 'enter',
        notes: 'Idle when the prompt returns after long output'
      },
      loop: {
        kickoffMessage: 'Run npm test and fix one failing test',
        messageStrategy: 'Use the previous output to identify remaining failing tests',
        completionCriteria: 'Stop successfully when the output confirms all tests pass',
        stopConditions: ['The same error repeats three times in a row'],
        humanEscalation: 'Pause if a user confirmation question appears',
        maxIterations: 20
      },
      waitStrategy: {
        type: 'hybrid',
        pollMs: 1500,
        stabilitySeconds: 8,
        minWaitSeconds: 5,
        timeoutSeconds: 600
      },
      status: 'ready'
    })
    expect(result.success).toBe(true)
  })

  it('fills defaults for an empty object', () => {
    const spec = emptyLoopSpec()
    expect(spec.status).toBe('drafting')
    expect(spec.loop.maxIterations).toBe(20)
    expect(spec.waitStrategy.pollMs).toBe(1500)
    expect(specReadyFieldsFilled(spec)).toBe(false)
  })

  it('rejects invalid sendMethod', () => {
    const result = LoopSpecSchema.safeParse({
      harness: { name: 'x', type: 'CLI', sendMethod: 'telepathy', notes: '' }
    })
    expect(result.success).toBe(false)
  })
})

describe('MappingSchema', () => {
  it('parses the normative example (§4.2)', () => {
    const result = MappingSchema.safeParse({
      displayId: 1,
      composerPoint: { x: 812, y: 940 },
      sendPoint: { x: 1180, y: 940 },
      outputRegion: { x: 400, y: 120, w: 900, h: 700 },
      anchors: { composer: 'abc', send: 'def' },
      clearComposerBeforePaste: true
    })
    expect(result.success).toBe(true)
  })

  it('allows null sendPoint for enter-send harnesses', () => {
    const result = MappingSchema.safeParse({
      displayId: 1,
      composerPoint: { x: 1, y: 2 },
      sendPoint: null,
      outputRegion: { x: 0, y: 0, w: 10, h: 10 },
      anchors: { composer: 'abc', send: null }
    })
    expect(result.success).toBe(true)
  })
})

describe('DecisionSchema', () => {
  it('parses a send_message decision', () => {
    const result = DecisionSchema.safeParse({
      action: 'send_message',
      message: 'Next, fix the failing auth.test.ts cases.',
      reasoning: '3 of 12 tests are still failing',
      progressNote: 'iter3: 2 auth failures and 1 db failure remain'
    })
    expect(result.success).toBe(true)
  })

  it('rejects send_message without a message', () => {
    const result = DecisionSchema.safeParse({
      action: 'send_message',
      reasoning: 'x',
      progressNote: 'y'
    })
    expect(result.success).toBe(false)
  })

  it('accepts stop_success without a message', () => {
    const result = DecisionSchema.safeParse({
      action: 'stop_success',
      reasoning: 'all tests pass',
      progressNote: 'done'
    })
    expect(result.success).toBe(true)
  })
})

describe('RunStateSchema', () => {
  it('parses a mid-run snapshot (§4.4)', () => {
    const result = RunStateSchema.safeParse({
      runId: 'uuid',
      phase: 'INJECT',
      iteration: 3,
      maxIterations: 20,
      dryRun: false,
      history: [
        {
          iteration: 1,
          sentMessage: 'hi',
          outputImagePath: '/tmp/x.png',
          decision: {
            action: 'send_message',
            message: 'next',
            reasoning: 'r',
            progressNote: 'p'
          },
          waitResult: 'stable'
        }
      ],
      endReason: null
    })
    expect(result.success).toBe(true)
  })
})

describe('SavedLoopSchema', () => {
  it('parses a saved loop with null mapping and lastRun', () => {
    const result = SavedLoopSchema.safeParse({
      id: 'id-1',
      createdAt: new Date(0).toISOString(),
      spec: emptyLoopSpec(),
      mapping: null,
      lastRun: null
    })
    expect(result.success).toBe(true)
  })
})
