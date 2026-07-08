import OpenAI from 'openai'
import type {
  EasyInputMessage,
  ResponseInputMessageContentList
} from 'openai/resources/responses/responses'
import { getApiKey, getApiKeySource, getModel } from '../store/settings'
import type { ChatMessage } from '../../shared/types'

export class ApiKeyMissingError extends Error {
  constructor() {
    super('OpenAI API key is not configured')
    this.name = 'ApiKeyMissingError'
  }
}

class ModelAccessError extends Error {
  constructor(message: string, model: string) {
    super(
      `${message}\n\nThe active OpenAI project does not have access to model "${model}". Either grant the project access to it (platform.openai.com → Settings → Project → Limits → Allowed models), use an API key from a project that has access, or pick a different model in Settings.`
    )
    this.name = 'ModelAccessError'
  }
}

export function getClient(): OpenAI {
  const apiKey = getApiKey()
  if (!apiKey) throw new ApiKeyMissingError()
  return new OpenAI({ apiKey })
}

export interface StreamTextOptions {
  system: string
  messages: ChatMessage[]
  maxTokens?: number
  operation?: string
  onDelta?: (delta: string) => void
}

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504])
const RESPONSES_UNSUPPORTED_STATUS = new Set([400, 404, 405])

function configuredModel(): string {
  return getModel()
}

function debugBase(operation: string, path?: string): Record<string, unknown> {
  const projectEnv = process.env.OPENAI_PROJECT_ID || process.env.OPENAI_PROJECT || null
  const orgEnv = process.env.OPENAI_ORG_ID || process.env.OPENAI_ORG || null
  return {
    op: operation,
    path,
    model: configuredModel(),
    keySource: getApiKeySource(),
    hasProjectEnv: Boolean(projectEnv),
    projectEnv,
    projectEnvSent: false,
    hasOrgEnv: Boolean(orgEnv),
    orgEnv,
    orgEnvSent: false
  }
}

function errorDetails(err: unknown): Record<string, unknown> {
  const maybeError = err as {
    name?: unknown
    message?: unknown
    status?: unknown
    request_id?: unknown
    requestID?: unknown
    code?: unknown
    type?: unknown
  }
  return {
    errorName: typeof maybeError.name === 'string' ? maybeError.name : undefined,
    message: typeof maybeError.message === 'string' ? maybeError.message : String(err),
    status: maybeError.status,
    requestId: maybeError.request_id ?? maybeError.requestID,
    code: maybeError.code,
    type: maybeError.type
  }
}

function openAiErrorStatus(err: unknown): number | undefined {
  if (err instanceof OpenAI.APIError) return err.status
  const status = (err as { status?: unknown }).status
  return typeof status === 'number' ? status : undefined
}

function openAiErrorCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}

function isModelAccessError(err: unknown): boolean {
  const message = (err as { message?: unknown }).message
  return (
    openAiErrorStatus(err) === 403 ||
    openAiErrorCode(err) === 'model_not_found' ||
    (typeof message === 'string' && message.includes('does not have access to model'))
  )
}

function debugLog(event: string, details: Record<string, unknown>): void {
  try {
    console.log(`[openai-debug] ${event} ${JSON.stringify(details)}`)
  } catch {
    console.log('[openai-debug] failed to serialize debug details')
  }
}

function debugStart(
  operation: string,
  path: string,
  details: Record<string, unknown> = {}
): number {
  debugLog('request:start', { ...debugBase(operation, path), ...details })
  return Date.now()
}

function debugSuccess(
  operation: string,
  path: string,
  startedAt: number,
  details: Record<string, unknown> = {}
): void {
  debugLog('request:success', {
    ...debugBase(operation, path),
    ms: Date.now() - startedAt,
    ...details
  })
}

function debugFailure(
  operation: string,
  path: string,
  startedAt: number,
  err: unknown,
  details: Record<string, unknown> = {}
): void {
  debugLog('request:failure', {
    ...debugBase(operation, path),
    ms: Date.now() - startedAt,
    ...details,
    ...errorDetails(err)
  })
}

function toResponsesInput(messages: ChatMessage[]): EasyInputMessage[] {
  return messages.map((message) => ({
    role: message.role,
    content: message.content
  }))
}

function outputText(response: unknown): string {
  const direct = (response as { output_text?: unknown }).output_text
  if (typeof direct === 'string') return direct

  const output = (response as { output?: unknown }).output
  if (!Array.isArray(output)) return ''

  const parts: string[] = []
  for (const item of output) {
    const content = (item as { content?: unknown }).content
    if (!Array.isArray(content)) continue
    for (const part of content) {
      const text = (part as { text?: unknown }).text
      if (typeof text === 'string') parts.push(text)
    }
  }
  return parts.join('')
}

function streamDelta(event: unknown): string {
  const typed = event as { type?: unknown; delta?: unknown; text?: unknown }
  if (
    (typed.type === 'response.output_text.delta' ||
      typed.type === 'response.refusal.delta' ||
      typed.type === 'response.text.delta') &&
    typeof typed.delta === 'string'
  ) {
    return typed.delta
  }
  if (typed.type === 'response.output_text.delta' && typeof typed.text === 'string') {
    return typed.text
  }
  return ''
}

function normalizeOpenAiError(err: unknown): unknown {
  if (err instanceof ApiKeyMissingError) return err
  if (isModelAccessError(err)) {
    const message = (err as { message?: unknown }).message
    return new ModelAccessError(typeof message === 'string' ? message : String(err), getModel())
  }
  return err
}

function shouldRetry(err: unknown): boolean {
  if (isModelAccessError(err)) return false
  const status = openAiErrorStatus(err)
  return status === undefined || RETRYABLE_STATUS.has(status)
}

function shouldTryChatCompletionFallback(err: unknown): boolean {
  if (isModelAccessError(err)) return false
  const status = openAiErrorStatus(err)
  return status !== undefined && RESPONSES_UNSUPPORTED_STATUS.has(status)
}

async function backoff(attempt: number): Promise<void> {
  if (attempt > 0) {
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt))
  }
}

function chatCompletionMessages(
  system: string,
  messages: ChatMessage[]
): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
  return [
    { role: 'system', content: system },
    ...messages.map((message) => ({ role: message.role, content: message.content }))
  ]
}

async function streamWithChatCompletionsFallback(opts: StreamTextOptions): Promise<string> {
  const operation = opts.operation ?? 'chat.stream'
  const path = 'chat.fallback'
  const startedAt = debugStart(operation, path, {
    attempt: 'fallback',
    inputTurns: opts.messages.length,
    maxTokens: opts.maxTokens ?? 4096
  })
  const client = getClient()
  let stream: Awaited<ReturnType<typeof client.chat.completions.create>>
  try {
    stream = await client.chat.completions.create({
      model: configuredModel(),
      max_completion_tokens: opts.maxTokens ?? 4096,
      messages: chatCompletionMessages(opts.system, opts.messages),
      stream: true
    })
  } catch (err) {
    debugFailure(operation, path, startedAt, err, { attempt: 'fallback' })
    throw err
  }

  let full = ''
  try {
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content ?? ''
      if (delta) {
        full += delta
        opts.onDelta?.(delta)
      }
    }
    debugSuccess(operation, path, startedAt, { outputChars: full.length })
    return full
  } catch (err) {
    debugFailure(operation, path, startedAt, err, { attempt: 'fallback' })
    throw err
  }
}

async function streamWithMinimalResponses(opts: StreamTextOptions): Promise<string> {
  const operation = opts.operation ?? 'chat.stream'
  const path = 'responses.minimal'
  const startedAt = debugStart(operation, path, {
    attempt: 'fallback',
    inputTurns: opts.messages.length,
    maxTokens: opts.maxTokens ?? 4096
  })
  const client = getClient()
  let stream: Awaited<ReturnType<typeof client.responses.create>>
  try {
    stream = await client.responses.create({
      model: configuredModel(),
      instructions: opts.system,
      input: toResponsesInput(opts.messages),
      max_output_tokens: opts.maxTokens ?? 4096,
      stream: true
    })
  } catch (err) {
    debugFailure(operation, path, startedAt, err, { attempt: 'fallback' })
    throw err
  }

  let full = ''
  try {
    for await (const event of stream) {
      const delta = streamDelta(event)
      if (delta) {
        full += delta
        opts.onDelta?.(delta)
      }
    }
    debugSuccess(operation, path, startedAt, { outputChars: full.length })
    return full
  } catch (err) {
    debugFailure(operation, path, startedAt, err, { attempt: 'fallback' })
    throw err
  }
}

/**
 * Streaming helper for the configured model.
 *
 * Primary path follows current OpenAI guidance: Responses API first.
 * Fallbacks never switch models: if Responses is unavailable for the SDK/API
 * surface, retry on Chat Completions with the same model slug.
 */
export async function streamText(opts: StreamTextOptions): Promise<string> {
  const operation = opts.operation ?? 'chat.stream'
  let lastError: unknown
  for (let attempt = 0; attempt <= 2; attempt++) {
    if (attempt > 0) {
      debugLog('request:retry-scheduled', {
        ...debugBase(operation, 'responses.full'),
        attempt,
        backoffMs: 1000 * 2 ** attempt
      })
    }
    await backoff(attempt)
    const path = 'responses.full'
    const startedAt = debugStart(operation, path, {
      attempt,
      inputTurns: opts.messages.length,
      maxTokens: opts.maxTokens ?? 4096
    })
    try {
      const client = getClient()
      const stream = await client.responses.create({
        model: configuredModel(),
        instructions: opts.system,
        input: toResponsesInput(opts.messages),
        max_output_tokens: opts.maxTokens ?? 4096,
        reasoning: { effort: 'medium' },
        text: { verbosity: 'low' },
        stream: true
      })

      let full = ''
      for await (const event of stream) {
        const delta = streamDelta(event)
        if (delta) {
          full += delta
          opts.onDelta?.(delta)
        }
      }
      debugSuccess(operation, path, startedAt, { attempt, outputChars: full.length })
      return full
    } catch (err) {
      debugFailure(operation, path, startedAt, err, { attempt })
      lastError = normalizeOpenAiError(err)
      if (lastError instanceof ApiKeyMissingError || lastError instanceof ModelAccessError) {
        throw lastError
      }
      if (shouldTryChatCompletionFallback(err)) {
        try {
          return await streamWithMinimalResponses(opts)
        } catch (minimalErr) {
          if (!shouldTryChatCompletionFallback(minimalErr)) throw normalizeOpenAiError(minimalErr)
        }
        return streamWithChatCompletionsFallback(opts).catch((fallbackErr) => {
          throw normalizeOpenAiError(fallbackErr)
        })
      }
      if (!shouldRetry(err)) throw lastError
    }
  }
  throw lastError
}

async function completeWithMinimalResponses(opts: {
  system: string
  inputContent: string | ResponseInputMessageContentList
  maxTokens?: number
  operation?: string
}): Promise<string> {
  const operation = opts.operation ?? 'complete'
  const path = 'responses.minimal'
  const startedAt = debugStart(operation, path, {
    attempt: 'fallback',
    hasImage: Array.isArray(opts.inputContent),
    maxTokens: opts.maxTokens ?? 6000
  })
  const client = getClient()
  try {
    const response = await client.responses.create({
      model: configuredModel(),
      instructions: opts.system,
      input: [{ role: 'user', content: opts.inputContent }],
      max_output_tokens: opts.maxTokens ?? 6000
    })
    const text = outputText(response)
    debugSuccess(operation, path, startedAt, { outputChars: text.length })
    return text
  } catch (err) {
    debugFailure(operation, path, startedAt, err, { attempt: 'fallback' })
    throw err
  }
}

/**
 * Non-streaming completion with optional image, used by Plan/Runtime agents.
 * Uses the configured model through Responses first, with same-model Chat
 * Completions fallback only if the Responses endpoint surface is unavailable.
 */
export async function completeText(opts: {
  system: string
  userText: string
  imagePngBase64?: string
  maxTokens?: number
  operation?: string
}): Promise<string> {
  const operation = opts.operation ?? 'complete'
  const inputContent: string | ResponseInputMessageContentList = opts.imagePngBase64
    ? [
        { type: 'input_text', text: opts.userText },
        {
          type: 'input_image',
          image_url: `data:image/png;base64,${opts.imagePngBase64}`,
          detail: 'auto'
        }
      ]
    : opts.userText

  let lastError: unknown
  for (let attempt = 0; attempt <= 2; attempt++) {
    if (attempt > 0) {
      debugLog('request:retry-scheduled', {
        ...debugBase(operation, 'responses.full'),
        attempt,
        backoffMs: 1000 * 2 ** attempt
      })
    }
    await backoff(attempt)
    const path = 'responses.full'
    const startedAt = debugStart(operation, path, {
      attempt,
      hasImage: Boolean(opts.imagePngBase64),
      maxTokens: opts.maxTokens ?? 6000
    })
    try {
      const client = getClient()
      const response = await client.responses.create({
        model: configuredModel(),
        instructions: opts.system,
        input: [{ role: 'user', content: inputContent }],
        max_output_tokens: opts.maxTokens ?? 6000,
        reasoning: { effort: 'medium' },
        text: { verbosity: 'low' }
      })
      const text = outputText(response)
      debugSuccess(operation, path, startedAt, { attempt, outputChars: text.length })
      return text
    } catch (err) {
      debugFailure(operation, path, startedAt, err, { attempt })
      lastError = normalizeOpenAiError(err)
      if (lastError instanceof ApiKeyMissingError || lastError instanceof ModelAccessError) {
        throw lastError
      }
      if (shouldTryChatCompletionFallback(err)) {
        try {
          return await completeWithMinimalResponses({
            system: opts.system,
            inputContent,
            maxTokens: opts.maxTokens,
            operation
          })
        } catch (minimalErr) {
          if (!shouldTryChatCompletionFallback(minimalErr)) throw normalizeOpenAiError(minimalErr)
        }
        if (opts.imagePngBase64) throw lastError
        return completeWithChatCompletionsFallback(opts).catch((fallbackErr) => {
          throw normalizeOpenAiError(fallbackErr)
        })
      }
      if (!shouldRetry(err)) throw lastError
    }
  }
  throw lastError
}

async function completeWithChatCompletionsFallback(opts: {
  system: string
  userText: string
  maxTokens?: number
  operation?: string
}): Promise<string> {
  const operation = opts.operation ?? 'complete'
  const path = 'chat.fallback'
  const startedAt = debugStart(operation, path, {
    attempt: 'fallback',
    maxTokens: opts.maxTokens ?? 6000
  })
  const client = getClient()
  try {
    const response = await client.chat.completions.create({
      model: configuredModel(),
      max_completion_tokens: opts.maxTokens ?? 6000,
      messages: [
        { role: 'system', content: opts.system },
        { role: 'user', content: opts.userText }
      ]
    })
    const text = response.choices[0]?.message?.content ?? ''
    debugSuccess(operation, path, startedAt, { outputChars: text.length })
    return text
  } catch (err) {
    debugFailure(operation, path, startedAt, err, { attempt: 'fallback' })
    throw err
  }
}

/** Cheap ping used by Settings to validate the key and model project access. */
export async function pingApi(): Promise<{ ok: boolean; error?: string }> {
  const operation = 'settings.ping'
  const path = 'responses.full'
  const startedAt = debugStart(operation, path, { maxTokens: 16 })
  try {
    const client = getClient()
    await client.responses.create({
      model: configuredModel(),
      input: [{ role: 'user', content: 'ping' }],
      max_output_tokens: 16,
      reasoning: { effort: 'low' },
      text: { verbosity: 'low' }
    })
    debugSuccess(operation, path, startedAt)
    return { ok: true }
  } catch (err) {
    debugFailure(operation, path, startedAt, err)
    const normalized = normalizeOpenAiError(err)
    return {
      ok: false,
      error: normalized instanceof Error ? normalized.message : String(normalized)
    }
  }
}
