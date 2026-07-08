import { globalShortcut, powerSaveBlocker } from 'electron'
import { IPC } from '../shared/ipcChannels'
import type { Decision, RunState } from '../shared/schemas'
import type { RunStartOptions } from '../shared/types'
import { LoopEngine, type DecideContext } from './engine/loopEngine'
import { macAdapter } from './automation/adapter'
import { decide as runtimeDecide } from './agents/runtimeAgent'
import { getRedactLogs } from './store/settings'
import { pushToRenderer } from './windows/mainWindow'
import { appState } from './ipc'

let engine: LoopEngine | null = null
let blockerId: number | null = null
let onRunEnded: ((state: RunState) => void) | null = null

export function setRunEndedHook(cb: (state: RunState) => void): void {
  onRunEnded = cb
}

export function isRunning(): boolean {
  return engine !== null
}

/** Dry-run DECIDE stub (§Ch6): no vision, canned message. */
async function dryRunDecide(ctx: DecideContext): Promise<Decision> {
  return {
    action: 'send_message',
    message: `[dry-run] iteration ${ctx.history.length + 1} message`,
    reasoning: 'dry run — stubbed decision, no vision call',
    progressNote: `iter${ctx.history.length}: dry-run step complete`
  }
}

function log(line: string): void {
  const redact = getRedactLogs()
  console.log(`[engine] ${redact ? line.replace(/"[^"]*"/g, '"…"') : line}`)
}

export function startRun(opts: RunStartOptions): { ok: boolean; error?: string } {
  if (engine) return { ok: false, error: 'A loop is already running' }
  const spec = appState.currentSpec
  const mapping = appState.currentMapping
  if (!mapping) return { ok: false, error: 'No mapping found. Complete screen mapping first.' }
  if (!spec.loop.kickoffMessage.trim()) return { ok: false, error: 'kickoffMessage is empty' }

  engine = new LoopEngine({
    spec,
    mapping,
    adapter: macAdapter,
    dryRun: opts.dryRun,
    semiAuto: opts.semiAuto,
    decide: (ctx) => (ctx.dryRun ? dryRunDecide(ctx) : runtimeDecide(ctx)),
    onEvent: (state) => pushToRenderer(IPC.RUN_EVENT, { state }),
    log
  })

  // §Ch6 kill switch: ⌘⇧Esc aborts within a second, from any phase
  try {
    globalShortcut.register('CommandOrControl+Shift+Escape', () => {
      engine?.kill()
    })
  } catch {
    log('kill switch registration failed')
  }
  // §Ch10 hardening: keep the machine awake while a loop runs
  try {
    blockerId = powerSaveBlocker.start('prevent-display-sleep')
  } catch {
    blockerId = null
  }

  void engine
    .run()
    .catch((err) => {
      log(`engine crashed: ${err instanceof Error ? err.message : err}`)
      return engine?.state ?? null
    })
    .then((finalState) => {
      globalShortcut.unregister('CommandOrControl+Shift+Escape')
      if (blockerId !== null && powerSaveBlocker.isStarted(blockerId)) {
        powerSaveBlocker.stop(blockerId)
      }
      blockerId = null
      const state = finalState ?? engine?.state ?? null
      engine = null
      if (state) {
        pushToRenderer(IPC.RUN_EVENT, { state })
        onRunEnded?.(state)
      }
    })

  return { ok: true }
}

export function pauseRun(): void {
  engine?.requestPause()
}

export function resumeRun(withMessage?: string): void {
  engine?.resume(withMessage)
}

export function stopRun(): void {
  engine?.requestStop()
}

export function approveRun(message: string): void {
  engine?.approve(message)
}
