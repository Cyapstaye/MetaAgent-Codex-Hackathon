import { completeText } from './openai'
import { runtimeAgentSystem } from './prompts'
import {
  DecisionSchema,
  type Decision,
  type IterationRecord,
  type LoopSpec,
  type WaitResult
} from '../../shared/schemas'

const LEDGER_MAX_LINES = 30

/**
 * §5.4 history compression: one progressNote line per past iteration; only the
 * latest screenshot is ever attached. Over 30 lines, the head is elided.
 */
export function buildLedger(history: IterationRecord[]): string {
  const lines = history.map((h) => {
    const note = h.decision?.progressNote?.trim()
    const sent = h.sentMessage.length > 80 ? `${h.sentMessage.slice(0, 80)}…` : h.sentMessage
    return `iter${h.iteration}: sent=${JSON.stringify(sent)}${note ? ` | ${note}` : ''}${
      h.waitResult === 'timeout' ? ' | (wait timed out)' : ''
    }`
  })
  if (lines.length > LEDGER_MAX_LINES) {
    return ['…(earlier iterations omitted)', ...lines.slice(-LEDGER_MAX_LINES)].join('\n')
  }
  return lines.length ? lines.join('\n') : '(first decision — no prior iterations)'
}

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

/**
 * Runtime Agent (§5.3): decide the next action from the loop spec, the ledger
 * and the latest output-region screenshot. Invalid JSON → one retry with the
 * error; a second failure throws (the engine converts that into PAUSED).
 */
export async function decide(input: {
  spec: LoopSpec
  history: IterationRecord[]
  latestCapturePngBase64: string
  waitResult: WaitResult
}): Promise<Decision> {
  const system = runtimeAgentSystem(
    JSON.stringify(input.spec, null, 2),
    buildLedger(input.history.slice(0, -1)), // current iteration is judged from the screenshot
    input.waitResult
  )
  const current = input.history[input.history.length - 1]
  const userText =
    (current
      ? `This iteration (${current.iteration}) the following message was just sent to the harness:\n` +
        `${current.sentMessage}\n\nThe attached screenshot shows the output region after that message.\n\n`
      : '') + 'Decide the next action for this iteration. Respond with ONLY the JSON object.'

  let raw = await completeText({
    operation: 'runtime.decide',
    system,
    userText,
    imagePngBase64: input.latestCapturePngBase64,
    maxTokens: 6000
  })
  let parseError: string
  try {
    const parsed = DecisionSchema.safeParse(JSON.parse(extractJson(raw)))
    if (parsed.success) return parsed.data
    parseError = parsed.error.message
  } catch (err) {
    parseError = err instanceof Error ? err.message : String(err)
  }

  raw = await completeText({
    operation: 'runtime.decide.retry',
    system,
    userText:
      `${userText}\n\nYOUR PREVIOUS OUTPUT WAS INVALID:\n${raw}\n\nERROR:\n${parseError}\n\n` +
      `Return ONLY the corrected JSON object.`,
    imagePngBase64: input.latestCapturePngBase64,
    maxTokens: 6000
  })
  return DecisionSchema.parse(JSON.parse(extractJson(raw)))
}
