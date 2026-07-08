import { emptyLoopSpec, type LoopSpec } from '../../../shared/schemas'
import { DEFAULT_MODEL } from '../../../shared/models'
import type { ChatDeltaPayload, ChatDonePayload } from '../../../shared/types'

/**
 * In Electron this is the preload bridge. In a plain browser (vite preview,
 * UI development) it falls back to a lightweight mock so views stay testable.
 */

type AnyApi = Window['api']

function makeBrowserMock(): AnyApi {
  let spec: LoopSpec = emptyLoopSpec()
  const listeners: Record<string, ((p: never) => void)[]> = {
    delta: [],
    done: [],
    spec: []
  }
  const emit = (kind: string, payload: unknown): void => {
    for (const cb of listeners[kind] ?? []) (cb as (p: unknown) => void)(payload)
  }

  const MOCK_TURNS: { reply: string; patch: (s: LoopSpec) => LoopSpec }[] = [
    {
      reply: 'Got it. Which harness should this run in? (browser mock mode)',
      patch: (s) => ({ ...s, title: 'Mock Loop', objective: 'Mock objective' })
    },
    {
      reply: 'I drafted the strategy. What should count as completion?',
      patch: (s) => ({
        ...s,
        harness: { name: 'Mock Harness', type: 'GUI', sendMethod: 'click', notes: '' },
        loop: { ...s.loop, kickoffMessage: 'Start message', messageStrategy: 'Mock strategy' }
      })
    },
    {
      reply: 'Ready. Press Confirm Plan when you want to continue.',
      patch: (s) => ({
        ...s,
        loop: { ...s.loop, completionCriteria: 'Stop when DONE appears' },
        status: 'ready'
      })
    }
  ]
  let turn = 0

  return {
    getSettings: async () => ({
      model: DEFAULT_MODEL,
      hasApiKey: false,
      apiKeySource: 'none',
      redactLogs: false
    }),
    setSettings: async () => ({
      model: DEFAULT_MODEL,
      hasApiKey: true,
      apiKeySource: 'saved',
      redactLogs: false
    }),
    testApiKey: async () => ({ ok: false, error: 'browser mock' }),
    preflightCheck: async () => ({
      cliclickInstalled: false,
      accessibilityGranted: false,
      screenRecordingGranted: false,
      apiKeySet: false,
      ok: false
    }),
    chatSend: async (text: string) => {
      void text
      const t = MOCK_TURNS[Math.min(turn++, MOCK_TURNS.length - 1)]
      const turnId = String(Date.now())
      let i = 0
      const iv = setInterval(() => {
        i += 4
        if (i >= t.reply.length) {
          clearInterval(iv)
          emit('done', { turnId, fullText: t.reply } satisfies ChatDonePayload)
          spec = t.patch(spec)
          setTimeout(() => emit('spec', spec), 300)
        } else {
          emit('delta', {
            turnId,
            delta: t.reply.slice(Math.max(0, i - 4), i)
          } satisfies ChatDeltaPayload)
        }
      }, 30)
      return { ok: true }
    },
    chatReset: async (s?: LoopSpec) => {
      spec = s ? { ...s, status: 'ready' } : emptyLoopSpec()
      turn = 0
      setTimeout(() => emit('spec', spec), 0)
    },
    onChatDelta: (cb) => {
      listeners.delta.push(cb as never)
      return () => {}
    },
    onChatDone: (cb) => {
      listeners.done.push(cb as never)
      return () => {}
    },
    onSpecUpdated: (cb) => {
      listeners.spec.push(cb as never)
      return () => {}
    },
    specConfirm: async () => ({
      spec: { ...spec, status: 'confirmed' as const },
      displays: [
        {
          id: 1,
          label: 'Mock Display',
          bounds: { x: 0, y: 0, width: 1440, height: 900 },
          primary: true
        }
      ]
    }),
    mappingStart: async () => {},
    mappingCancel: async () => {},
    mappingStep: () => {},
    onMappingStep: () => () => {},
    onMappingDone: () => () => {},
    automationTest: async () => ({ ok: false, error: 'browser mock' }),
    runStart: async () => ({ ok: false, error: 'browser mock' }),
    runPause: async () => {},
    runResume: async () => {},
    runStop: async () => {},
    runApprove: async () => {},
    onRunEvent: () => () => {},
    loopsList: async () => [],
    loopsSave: async () => [],
    loopsLoad: async () => null,
    loopsDelete: async () => [],
    readImage: async () => null
  }
}

export const api: AnyApi =
  typeof window !== 'undefined' && window.api ? window.api : makeBrowserMock()

export const isElectron = typeof window !== 'undefined' && Boolean(window.api)
