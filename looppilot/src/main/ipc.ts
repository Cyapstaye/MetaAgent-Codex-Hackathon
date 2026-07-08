import { ipcMain, screen } from 'electron'
import { randomUUID } from 'crypto'
import { readFileSync } from 'fs'
import { resolve, sep } from 'path'
import { IPC } from '../shared/ipcChannels'
import {
  emptyLoopSpec,
  LoopSpecSchema,
  SavedLoopSchema,
  type LoopSpec,
  type Mapping,
  type RunState
} from '../shared/schemas'
import { deleteLoop, getLoop, listLoops, saveLoop } from './store/loops'
import type { ChatDonePayload, DisplayInfo } from '../shared/types'
import { getSettingsView, setSettings } from './store/settings'
import { pingApi, ApiKeyMissingError } from './agents/openai'
import { preflightCheck } from './automation/permissions'
import { macAdapter } from './automation/adapter'
import type { AutomationTestRequest, AutomationTestResult } from '../shared/types'
import { ChatAgent } from './agents/chatAgent'
import { updateSpec } from './agents/planAgent'
import { pushToRenderer } from './windows/mainWindow'
import { runsDir } from './store/runArtifacts'

// ---------------------------------------------------------------------------
// App state — single source of truth lives here in the main process.
// ---------------------------------------------------------------------------

export const appState = {
  chatAgent: new ChatAgent(),
  currentSpec: emptyLoopSpec() as LoopSpec,
  currentMapping: null as Mapping | null,
  /** id of the SavedLoop the current builder session belongs to (Ch9) */
  currentLoopId: null as string | null
}

/**
 * §Ch9 auto-save: persist the current spec+mapping (and optionally the run
 * result) as a SavedLoop. Called after mapping completes and when a run ends.
 */
export function persistCurrentLoop(lastRun?: RunState): void {
  if (!appState.currentMapping) return
  const id = appState.currentLoopId ?? randomUUID()
  appState.currentLoopId = id
  const existing = getLoop(id)
  saveLoop({
    id,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    spec: appState.currentSpec,
    mapping: appState.currentMapping,
    lastRun: lastRun ?? existing?.lastRun ?? null
  })
}

// Plan Agent concurrency: at most 1 in flight; a chat turn landing mid-flight
// queues exactly one re-run with the latest conversation (§Ch3).
let planRunning = false
let planQueued = false
let chatReplyListenerRegistered = false

async function runPlanAgent(): Promise<void> {
  if (planRunning) {
    planQueued = true
    console.log('[planAgent-debug] queued because another plan update is running')
    return
  }
  planRunning = true
  const startedAt = Date.now()
  const historyTurns = appState.chatAgent.getHistory().length
  console.log(`[planAgent-debug] start historyTurns=${historyTurns}`)
  try {
    const updated = await updateSpec(appState.currentSpec, appState.chatAgent.getHistory())
    // never regress a confirmed spec back to drafting mid-mapping
    if (appState.currentSpec.status !== 'confirmed') {
      appState.currentSpec = updated
      pushToRenderer(IPC.SPEC_UPDATED, updated)
    }
    console.log(
      `[planAgent-debug] done ms=${Date.now() - startedAt} status=${updated.status} pushed=${appState.currentSpec.status !== 'confirmed'}`
    )
  } catch (err) {
    // Plan agent failure must never crash the app (§DoD 4) — log and move on.
    console.error(
      `[planAgent-debug] fail ms=${Date.now() - startedAt} historyTurns=${historyTurns}`,
      err
    )
    console.error('[planAgent] failed:', err instanceof Error ? err.message : err)
  } finally {
    planRunning = false
    if (planQueued) {
      planQueued = false
      void runPlanAgent()
    }
  }
}

// ---------------------------------------------------------------------------

export function registerIpc(): void {
  if (!chatReplyListenerRegistered) {
    appState.chatAgent.onAssistantReply((event) => {
      // The document/spec updater listens for completed assistant replies so it
      // only runs after the conversation history includes the assistant turn.
      console.log(
        `[planAgent-debug] queued-after-assistant-reply historyTurns=${event.history.length} assistantChars=${event.assistantText.length}`
      )
      void runPlanAgent()
    })
    chatReplyListenerRegistered = true
  }

  // ---- settings ----
  ipcMain.handle(IPC.SETTINGS_GET, () => getSettingsView())
  ipcMain.handle(IPC.SETTINGS_SET, async (_e, patch) => {
    if (patch && patch.__ping) return pingApi()
    return setSettings(patch ?? {})
  })

  // ---- chat / spec pipeline ----
  ipcMain.handle(IPC.CHAT_SEND, async (_e, text: string) => {
    const turnId = randomUUID()
    const startedAt = Date.now()
    console.log(`[chat-debug] send:start turnId=${turnId} userChars=${text.length}`)
    try {
      const fullText = await appState.chatAgent.sendUserMessage(text, (delta) => {
        pushToRenderer(IPC.CHAT_DELTA, { turnId, delta })
      })
      const done: ChatDonePayload = { turnId, fullText }
      pushToRenderer(IPC.CHAT_DONE, done)
      console.log(
        `[chat-debug] send:done turnId=${turnId} ms=${Date.now() - startedAt} assistantChars=${fullText.length}`
      )
      return { ok: true }
    } catch (err) {
      const message =
        err instanceof ApiKeyMissingError
          ? 'API_KEY_MISSING'
          : err instanceof Error
            ? err.message
            : String(err)
      pushToRenderer(IPC.CHAT_DONE, { turnId, fullText: '', error: message })
      console.error(
        `[chat-debug] send:fail turnId=${turnId} ms=${Date.now() - startedAt} error=${message}`
      )
      return { ok: false, error: message }
    }
  })

  ipcMain.handle(IPC.CHAT_RESET, (_e, spec?: unknown) => {
    appState.chatAgent.reset()
    appState.currentLoopId = null
    if (spec) {
      const parsed = LoopSpecSchema.safeParse(spec)
      appState.currentSpec = parsed.success
        ? { ...parsed.data, status: 'drafting' }
        : emptyLoopSpec()
      // duplicated loops start from the old spec but must be re-confirmed
      if (parsed.success) {
        const filled = Boolean(
          appState.currentSpec.objective.trim() &&
          appState.currentSpec.harness.name.trim() &&
          appState.currentSpec.loop.kickoffMessage.trim() &&
          appState.currentSpec.loop.completionCriteria.trim()
        )
        if (filled) appState.currentSpec = { ...appState.currentSpec, status: 'ready' }
      }
    } else {
      appState.currentSpec = emptyLoopSpec()
    }
    appState.currentMapping = null
    pushToRenderer(IPC.SPEC_UPDATED, appState.currentSpec)
  })

  ipcMain.handle(IPC.SPEC_CONFIRM, () => {
    appState.currentSpec = { ...appState.currentSpec, status: 'confirmed' }
    const displays: DisplayInfo[] = screen.getAllDisplays().map((d) => ({
      id: d.id,
      label: d.label || `Display ${d.id}`,
      bounds: d.bounds,
      primary: d.id === screen.getPrimaryDisplay().id
    }))
    return { spec: appState.currentSpec, displays }
  })

  // ---- preflight ----
  ipcMain.handle(IPC.PREFLIGHT_CHECK, () => preflightCheck())

  // ---- mapping (handlers imported lazily to avoid a require cycle with appState) ----
  ipcMain.handle(
    IPC.MAPPING_START,
    async (_e, displayId: number, only?: 'composer' | 'send' | 'output') => {
      const { startMapping } = await import('./mappingSession')
      startMapping(displayId, only)
    }
  )
  ipcMain.handle(IPC.MAPPING_CANCEL, async () => {
    const { cancelMapping } = await import('./mappingSession')
    cancelMapping()
  })
  ipcMain.on(IPC.MAPPING_STEP, async (_e, payload) => {
    const { handleStep } = await import('./mappingSession')
    void handleStep(payload)
  })

  // ---- automation single-shot (DevBench) ----
  ipcMain.handle(
    IPC.AUTOMATION_TEST,
    async (_e, req: AutomationTestRequest): Promise<AutomationTestResult> => {
      try {
        switch (req.kind) {
          case 'click':
            await macAdapter.click({ x: req.x, y: req.y })
            return { ok: true }
          case 'paste':
            await macAdapter.copyToClipboard(req.text)
            await macAdapter.paste()
            return { ok: true }
          case 'pressEnter':
            await macAdapter.pressEnter()
            return { ok: true }
          case 'selectAllAndDelete':
            await macAdapter.selectAllAndDelete()
            return { ok: true }
          case 'captureRegion': {
            const buf = await macAdapter.captureRegion({
              x: req.x,
              y: req.y,
              w: req.w,
              h: req.h
            })
            return { ok: true, imageBase64: buf.toString('base64') }
          }
          case 'cursorPos': {
            const cursor = await macAdapter.cursorPos()
            return { ok: true, cursor }
          }
        }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    }
  )

  // ---- run engine ----
  ipcMain.handle(IPC.RUN_START, async (_e, opts) => {
    const { startRun, setRunEndedHook } = await import('./runController')
    setRunEndedHook((state) => persistCurrentLoop(state))
    return startRun({ dryRun: Boolean(opts?.dryRun), semiAuto: Boolean(opts?.semiAuto) })
  })
  ipcMain.handle(IPC.RUN_PAUSE, async () => {
    const { pauseRun } = await import('./runController')
    pauseRun()
  })
  ipcMain.handle(IPC.RUN_RESUME, async (_e, withMessage?: string) => {
    const { resumeRun } = await import('./runController')
    resumeRun(typeof withMessage === 'string' && withMessage.trim() ? withMessage : undefined)
  })
  ipcMain.handle(IPC.RUN_STOP, async () => {
    const { stopRun } = await import('./runController')
    stopRun()
  })
  ipcMain.handle(IPC.RUN_APPROVE, async (_e, message: string) => {
    const { approveRun } = await import('./runController')
    approveRun(typeof message === 'string' ? message : '')
  })

  // ---- loop library ----
  ipcMain.handle(IPC.LOOPS_LIST, () => listLoops())
  ipcMain.handle(IPC.LOOPS_SAVE, (_e, loop) => {
    const parsed = SavedLoopSchema.safeParse(loop)
    return parsed.success ? saveLoop(parsed.data) : listLoops()
  })
  ipcMain.handle(IPC.LOOPS_DELETE, (_e, id: string) => deleteLoop(id))
  ipcMain.handle(IPC.LOOPS_LOAD, async (_e, id: string) => {
    const loop = getLoop(id)
    if (!loop) return null
    // load into main-process state for re-run
    appState.currentSpec = { ...loop.spec, status: 'confirmed' }
    appState.currentMapping = loop.mapping
    appState.currentLoopId = loop.id
    appState.chatAgent.reset()
    // fresh verify crops so the user re-checks the mapping against today's screen
    let verifyCrops: {
      composer: string
      send: string | null
      output: string
    } | null = null
    if (loop.mapping) {
      try {
        const m = loop.mapping
        const centered = (
          pt: { x: number; y: number },
          w: number,
          h: number
        ): Mapping['outputRegion'] => ({
          x: Math.round(pt.x - w / 2),
          y: Math.round(pt.y - h / 2),
          w,
          h
        })
        verifyCrops = {
          composer: (await macAdapter.captureRegion(centered(m.composerPoint, 240, 160))).toString(
            'base64'
          ),
          send: m.sendPoint
            ? (await macAdapter.captureRegion(centered(m.sendPoint, 240, 160))).toString('base64')
            : null,
          output: (await macAdapter.captureRegion(m.outputRegion)).toString('base64')
        }
      } catch {
        verifyCrops = null
      }
    }
    return { loop, verifyCrops }
  })

  // ---- misc: read a run artifact image as base64 (timeline thumbnails) ----
  // restricted to the runs directory — the renderer must not read arbitrary files
  ipcMain.handle('image:read', (_e, path: string) => {
    try {
      const resolved = resolve(String(path))
      if (!resolved.startsWith(runsDir() + sep)) return null
      return readFileSync(resolved).toString('base64')
    } catch {
      return null
    }
  })
}
