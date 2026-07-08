import { z } from 'zod'

// ---------------------------------------------------------------------------
// §4.1 LoopSpec — Plan Agent output
// ---------------------------------------------------------------------------

export const HarnessSchema = z.object({
  name: z.string().default(''),
  type: z.enum(['CLI', 'GUI']).default('GUI'),
  sendMethod: z.enum(['click', 'enter']).default('enter'),
  notes: z.string().default('')
})

export const LoopSectionSchema = z.object({
  kickoffMessage: z.string().default(''),
  messageStrategy: z.string().default(''),
  completionCriteria: z.string().default(''),
  stopConditions: z.array(z.string()).default([]),
  humanEscalation: z.string().default(''),
  maxIterations: z.number().int().positive().default(20)
})

export const WaitStrategySchema = z.object({
  type: z.literal('hybrid').default('hybrid'),
  pollMs: z.number().int().positive().default(1500),
  stabilitySeconds: z.number().positive().default(8),
  minWaitSeconds: z.number().nonnegative().default(5),
  timeoutSeconds: z.number().positive().default(600)
})

export const LoopSpecSchema = z.object({
  version: z.literal(1).default(1),
  title: z.string().default(''),
  objective: z.string().default(''),
  harness: HarnessSchema.default(() => HarnessSchema.parse({})),
  loop: LoopSectionSchema.default(() => LoopSectionSchema.parse({})),
  waitStrategy: WaitStrategySchema.default(() => WaitStrategySchema.parse({})),
  status: z.enum(['drafting', 'ready', 'confirmed']).default('drafting')
})

export type LoopSpec = z.infer<typeof LoopSpecSchema>
export type Harness = z.infer<typeof HarnessSchema>
export type WaitStrategy = z.infer<typeof WaitStrategySchema>

export function emptyLoopSpec(): LoopSpec {
  return LoopSpecSchema.parse({})
}

/** `ready` requires these fields to be meaningfully filled (§4.1). */
export function specReadyFieldsFilled(spec: LoopSpec): boolean {
  return Boolean(
    spec.objective.trim() &&
    spec.harness.name.trim() &&
    spec.harness.sendMethod &&
    spec.loop.kickoffMessage.trim() &&
    spec.loop.completionCriteria.trim() &&
    spec.loop.maxIterations > 0
  )
}

// ---------------------------------------------------------------------------
// §4.2 Mapping
// ---------------------------------------------------------------------------

export const PointSchema = z.object({ x: z.number(), y: z.number() })
export const RectSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number()
})

export const MappingSchema = z.object({
  displayId: z.number(),
  composerPoint: PointSchema,
  sendPoint: PointSchema.nullable(), // null when sendMethod is "enter"
  outputRegion: RectSchema,
  anchors: z.object({
    composer: z.string(), // 60x60pt crop, base64 png
    send: z.string().nullable()
  }),
  clearComposerBeforePaste: z.boolean().default(true)
})

export type Point = z.infer<typeof PointSchema>
export type Rect = z.infer<typeof RectSchema>
export type Mapping = z.infer<typeof MappingSchema>

// ---------------------------------------------------------------------------
// §4.3 Runtime Agent Decision (strict JSON)
// ---------------------------------------------------------------------------

export const DecisionSchema = z
  .object({
    action: z.enum(['send_message', 'stop_success', 'stop_failure', 'pause_for_human']),
    message: z.string().optional(),
    reasoning: z.string(),
    progressNote: z.string()
  })
  .refine((d) => d.action !== 'send_message' || Boolean(d.message && d.message.trim()), {
    message: 'message is required when action is send_message'
  })

export type Decision = z.infer<typeof DecisionSchema>

// ---------------------------------------------------------------------------
// §4.4 RunState (engine → UI event payload)
// ---------------------------------------------------------------------------

export const RunPhaseSchema = z.enum([
  'IDLE',
  'PREPARE',
  'INJECT',
  'WAIT',
  'CAPTURE',
  'DECIDE',
  'PAUSED',
  'DONE',
  'ABORTED'
])
export type RunPhase = z.infer<typeof RunPhaseSchema>

export const WaitResultSchema = z.enum(['stable', 'timeout'])
export type WaitResult = z.infer<typeof WaitResultSchema>

export const IterationRecordSchema = z.object({
  iteration: z.number().int(),
  sentMessage: z.string(),
  outputImagePath: z.string().nullable(),
  decision: DecisionSchema.nullable(),
  waitResult: WaitResultSchema.nullable()
})
export type IterationRecord = z.infer<typeof IterationRecordSchema>

export const EndReasonSchema = z.enum([
  'success',
  'failure',
  'max_iterations',
  'user_stop',
  'kill_switch',
  'drift_paused',
  'agent_error',
  'automation_error'
])
export type EndReason = z.infer<typeof EndReasonSchema>

export const RunStateSchema = z.object({
  runId: z.string(),
  phase: RunPhaseSchema,
  iteration: z.number().int(),
  maxIterations: z.number().int(),
  dryRun: z.boolean(),
  semiAuto: z.boolean().default(false),
  history: z.array(IterationRecordSchema),
  endReason: EndReasonSchema.nullable(),
  pauseReason: z.string().nullable().default(null),
  /** semi-auto: message proposed by DECIDE, awaiting user approval before INJECT */
  pendingMessage: z.string().nullable().default(null),
  startedAt: z.string().nullable().default(null),
  endedAt: z.string().nullable().default(null)
})
export type RunState = z.infer<typeof RunStateSchema>

// ---------------------------------------------------------------------------
// §4.5 SavedLoop
// ---------------------------------------------------------------------------

export const SavedLoopSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  spec: LoopSpecSchema,
  mapping: MappingSchema.nullable(),
  lastRun: RunStateSchema.nullable()
})
export type SavedLoop = z.infer<typeof SavedLoopSchema>
