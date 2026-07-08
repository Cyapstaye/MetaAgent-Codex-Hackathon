import { completeText } from './openai'
import { planAgentSystem } from './prompts'
import { LoopSpecSchema, type LoopSpec } from '../../shared/schemas'
import type { ChatMessage } from '../../shared/types'

/** Strip accidental markdown fences and extract the outermost JSON object. */
function extractJson(text: string): string {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) return trimmed
  return trimmed.slice(start, end + 1)
}

function buildUserText(currentSpec: LoopSpec, conversation: ChatMessage[]): string {
  const convo = conversation.map((m) => `${m.role.toUpperCase()}: ${m.content}`).join('\n\n')
  return `CURRENT LOOP SPEC:\n${JSON.stringify(currentSpec, null, 2)}\n\nCONVERSATION:\n${convo}`
}

/**
 * Plan Agent — (current spec + full conversation) → updated LoopSpec.
 * Invalid JSON gets one retry that includes the validation error (§Ch3).
 * Throws only if the retry also fails.
 */
export async function updateSpec(
  currentSpec: LoopSpec,
  conversation: ChatMessage[]
): Promise<LoopSpec> {
  const system = planAgentSystem()
  const userText = buildUserText(currentSpec, conversation)

  let raw = await completeText({ operation: 'plan.update', system, userText, maxTokens: 8000 })
  let parseError: string
  try {
    const candidate = JSON.parse(extractJson(raw))
    const result = LoopSpecSchema.safeParse({
      ...candidate,
      status: candidate.status ?? 'drafting'
    })
    if (result.success) return normalizeStatus(result.data)
    parseError = result.error.message
  } catch (err) {
    parseError = err instanceof Error ? err.message : String(err)
  }

  // one retry, feeding the error back
  raw = await completeText({
    operation: 'plan.update.retry',
    system,
    userText:
      `${userText}\n\nYOUR PREVIOUS OUTPUT WAS INVALID:\n${raw}\n\nERROR:\n${parseError}\n\n` +
      `Return ONLY the corrected JSON object.`,
    maxTokens: 8000
  })
  const candidate = JSON.parse(extractJson(raw))
  const result = LoopSpecSchema.parse({ ...candidate, status: candidate.status ?? 'drafting' })
  return normalizeStatus(result)
}

/** The model may claim "ready" prematurely (or forget to) — enforce §4.1 rules. */
function normalizeStatus(spec: LoopSpec): LoopSpec {
  const filled = Boolean(
    spec.objective.trim() &&
    spec.harness.name.trim() &&
    spec.loop.kickoffMessage.trim() &&
    spec.loop.completionCriteria.trim() &&
    spec.loop.maxIterations > 0
  )
  return { ...spec, status: filled ? 'ready' : 'drafting' }
}
