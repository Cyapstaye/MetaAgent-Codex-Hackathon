import { randomUUID } from 'crypto'
import type {
  Decision,
  EndReason,
  IterationRecord,
  LoopSpec,
  Mapping,
  RunState,
  WaitResult
} from '../../shared/schemas'
import type { AutomationAdapter } from '../automation/adapter'
import { waitForStability } from './stability'
import { checkDrift } from './anchors'
import { saveIterationCapture } from '../store/runArtifacts'

export interface DecideContext {
  spec: LoopSpec
  history: IterationRecord[]
  latestCapturePngBase64: string
  waitResult: WaitResult
  dryRun: boolean
}

export interface EngineDeps {
  spec: LoopSpec
  mapping: Mapping
  adapter: AutomationAdapter
  dryRun: boolean
  semiAuto: boolean
  decide: (ctx: DecideContext) => Promise<Decision>
  onEvent: (state: RunState) => void
  /** dry run narration + operational log */
  log?: (line: string) => void
}

class AbortedError extends Error {
  constructor() {
    super('aborted')
  }
}

class InterruptedError extends Error {
  constructor(readonly reason: 'stop' | 'pause') {
    super(reason)
  }
}

/**
 * §Ch6 Loop Engine — a sequential state machine:
 * PREPARE → INJECT → WAIT → CAPTURE → DECIDE → (INJECT … | DONE | PAUSED)
 * Pause/Stop apply at safe points (after the current action); the kill switch
 * aborts immediately and forbids any further injection.
 */
export class LoopEngine {
  readonly state: RunState
  private killed = false
  private stopRequested = false
  private pauseRequested = false
  private resumeWaiters: ((msg: string | undefined) => void)[] = []
  private approvalWaiters: ((msg: string) => void)[] = []
  /** message typed on Resume during a generic (checkpoint) pause — applied to the next INJECT */
  private resumeMessageOverride: string | null = null

  constructor(private deps: EngineDeps) {
    this.state = {
      runId: randomUUID(),
      phase: 'IDLE',
      iteration: 0,
      maxIterations: deps.spec.loop.maxIterations,
      dryRun: deps.dryRun,
      semiAuto: deps.semiAuto,
      history: [],
      endReason: null,
      pauseReason: null,
      pendingMessage: null,
      startedAt: new Date().toISOString(),
      endedAt: null
    }
  }

  // ------------------------------------------------------------------ control

  /** Kill switch (⌘⇧Esc): immediate abort, no further injection ever. */
  kill(): void {
    this.killed = true
    this.wakeAll()
  }

  requestStop(): void {
    this.stopRequested = true
    this.wakeAll()
  }

  requestPause(): void {
    this.pauseRequested = true
  }

  resume(withMessage?: string): void {
    this.pauseRequested = false
    const waiters = this.resumeWaiters
    this.resumeWaiters = []
    waiters.forEach((w) => w(withMessage))
  }

  approve(message: string): void {
    const waiters = this.approvalWaiters
    this.approvalWaiters = []
    waiters.forEach((w) => w(message))
  }

  private wakeAll(): void {
    this.resumeWaiters.forEach((w) => w(undefined))
    this.resumeWaiters = []
    // approvals resolve to empty → treated as stop below
    this.approvalWaiters.forEach((w) => w(''))
    this.approvalWaiters = []
  }

  // ------------------------------------------------------------------ helpers

  private emit(): void {
    this.deps.onEvent({ ...this.state, history: [...this.state.history] })
  }

  private setPhase(phase: RunState['phase']): void {
    this.state.phase = phase
    this.emit()
  }

  private log(line: string): void {
    this.deps.log?.(line)
  }

  /** Safe-point check between actions. */
  private async checkpoint(): Promise<void> {
    if (this.killed) throw new AbortedError()
    if (this.stopRequested) throw new InterruptedError('stop')
    if (this.pauseRequested) {
      const msg = await this.pauseHere('Paused by user')
      // a message typed here should reach the harness at the next INJECT
      if (msg?.trim()) this.resumeMessageOverride = msg
    }
  }

  /** Enter PAUSED and wait for resume; returns an optional user message. */
  private async pauseHere(reason: string): Promise<string | undefined> {
    this.state.pauseReason = reason
    this.setPhase('PAUSED')
    const msg = await new Promise<string | undefined>((res) => this.resumeWaiters.push(res))
    if (this.killed) throw new AbortedError()
    if (this.stopRequested) throw new InterruptedError('stop')
    this.state.pauseReason = null
    return msg
  }

  /** Failsafe: abort if the cursor sits in the 5×5pt top-left corner. */
  private async cornerFailsafe(): Promise<void> {
    try {
      const pos = await this.deps.adapter.cursorPos()
      if (pos.x >= 0 && pos.x <= 5 && pos.y >= 0 && pos.y <= 5) {
        this.killed = true
        throw new AbortedError()
      }
    } catch (err) {
      if (err instanceof AbortedError) throw err
      // cursor read failure alone shouldn't kill the run
    }
  }

  private async inject(message: string): Promise<void> {
    const { adapter, mapping, spec, dryRun } = this.deps
    if (dryRun) {
      this.log(
        `[dry-run] double-click composer (${mapping.composerPoint.x}, ${mapping.composerPoint.y})` +
          (mapping.clearComposerBeforePaste ? ' → ⌘A+Delete' : '') +
          ` → paste ${JSON.stringify(message.slice(0, 60))}${message.length > 60 ? '…' : ''}` +
          (spec.harness.sendMethod === 'enter'
            ? ' → Enter'
            : ` → double-click send (${mapping.sendPoint?.x}, ${mapping.sendPoint?.y})`)
      )
      await new Promise((r) => setTimeout(r, 400))
      return
    }
    if (this.killed) throw new AbortedError()
    // Stage the message on the clipboard first, then the harness only needs ⌘V.
    await adapter.copyToClipboard(message)
    await this.cornerFailsafe()
    await adapter.doubleClick(mapping.composerPoint)
    await new Promise((r) => setTimeout(r, 200))
    if (this.killed) throw new AbortedError()
    if (mapping.clearComposerBeforePaste) {
      await adapter.selectAllAndDelete()
      await new Promise((r) => setTimeout(r, 120))
    }
    if (this.killed) throw new AbortedError()
    await adapter.paste()
    await new Promise((r) => setTimeout(r, 300))
    if (this.killed) throw new AbortedError()
    await this.cornerFailsafe()
    if (spec.harness.sendMethod === 'enter' || !mapping.sendPoint) {
      await adapter.pressEnter()
    } else {
      await adapter.doubleClick(mapping.sendPoint)
    }
  }

  // ------------------------------------------------------------------ main run

  async run(): Promise<RunState> {
    let nextMessage = this.deps.spec.loop.kickoffMessage
    try {
      for (;;) {
        // ---- iteration bound ----
        if (this.state.iteration >= this.state.maxIterations) {
          return this.finish('max_iterations')
        }
        this.state.iteration += 1

        // ---- semi-auto approval gate (before any injection) ----
        if (this.deps.semiAuto) {
          this.state.pendingMessage = nextMessage
          this.state.pauseReason = 'Waiting for message approval (semi-auto)'
          this.setPhase('PAUSED')
          const approved = await new Promise<string>((res) => this.approvalWaiters.push(res))
          if (this.killed) throw new AbortedError()
          if (this.stopRequested || !approved.trim()) throw new InterruptedError('stop')
          nextMessage = approved
          this.state.pendingMessage = null
          this.state.pauseReason = null
        }

        // ---- PREPARE ----
        await this.checkpoint()
        this.setPhase('PREPARE')
        if (!this.deps.dryRun) {
          const drifted = await checkDrift(this.deps.mapping, this.deps.adapter)
          if (drifted) {
            const msg = await this.pauseHere(
              'The harness window appears to have moved (anchor drift detected). Check the window position and resume, or remap it.'
            )
            if (msg?.trim()) nextMessage = msg
          }
        }
        // §Ch10: capture/cliclick failures pause with a reason and retry only on
        // an explicit Resume — never a silent retry loop.
        let baseline: Buffer
        for (;;) {
          try {
            baseline = await this.deps.adapter.captureRegion(this.deps.mapping.outputRegion)
            break
          } catch (err) {
            await this.pauseHere(
              `Failed to capture the output area: ${err instanceof Error ? err.message : err}. Check Screen Recording permissions and the target display, then resume.`
            )
          }
        }

        // ---- INJECT ----
        await this.checkpoint()
        this.setPhase('INJECT')
        if (this.resumeMessageOverride?.trim()) {
          nextMessage = this.resumeMessageOverride
          this.resumeMessageOverride = null
        }
        const sentMessage = nextMessage
        for (;;) {
          try {
            await this.inject(sentMessage)
            break
          } catch (err) {
            if (err instanceof AbortedError) throw err
            await this.pauseHere(
              `Input injection failed: ${err instanceof Error ? err.message : err}. Check cliclick and permissions; resuming will send this message again.`
            )
            this.setPhase('INJECT')
          }
        }

        const record: IterationRecord = {
          iteration: this.state.iteration,
          sentMessage,
          outputImagePath: null,
          decision: null,
          waitResult: null
        }
        this.state.history.push(record)
        this.emit()

        // ---- WAIT ----
        await this.checkpoint()
        this.setPhase('WAIT')
        let waitResult: WaitResult
        let lastCapture: Buffer
        if (this.deps.dryRun) {
          this.log('[dry-run] wait: simulated 1.5s → stable')
          await new Promise((r) => setTimeout(r, 1500))
          waitResult = 'stable'
          lastCapture = baseline
        } else {
          // re-enter the wait after every pause/resume until it settles
          let waitBaseline = baseline
          for (;;) {
            const w = await waitForStability({
              rect: this.deps.mapping.outputRegion,
              strategy: this.deps.spec.waitStrategy,
              baseline: waitBaseline,
              capture: (rect) => this.deps.adapter.captureRegion(rect),
              isAborted: () => this.killed,
              isInterrupted: () => this.stopRequested || this.pauseRequested
            })
            if (w.result === 'aborted') throw new AbortedError()
            if (w.result === 'interrupted') {
              await this.checkpoint() // throws on stop; on pause, waits for resume
              this.setPhase('WAIT')
              waitBaseline = w.lastCapture
              continue
            }
            waitResult = w.result
            lastCapture = w.lastCapture
            break
          }
        }
        record.waitResult = waitResult

        // ---- CAPTURE ----
        await this.checkpoint()
        this.setPhase('CAPTURE')
        let finalCapture: Buffer
        try {
          finalCapture = this.deps.dryRun
            ? lastCapture
            : await this.deps.adapter.captureRegion(this.deps.mapping.outputRegion)
        } catch {
          finalCapture = lastCapture
        }
        try {
          record.outputImagePath = saveIterationCapture(
            this.state.runId,
            this.state.iteration,
            finalCapture
          )
        } catch (err) {
          this.log(`capture save failed: ${err instanceof Error ? err.message : err}`)
        }
        this.emit()

        // ---- DECIDE ----
        await this.checkpoint()
        this.setPhase('DECIDE')
        let decision: Decision
        for (;;) {
          try {
            decision = await this.deps.decide({
              spec: this.deps.spec,
              history: this.state.history,
              latestCapturePngBase64: finalCapture.toString('base64'),
              waitResult,
              dryRun: this.deps.dryRun
            })
            break
          } catch (err) {
            // malformed agent output / API failure → PAUSED, never crash (§DoD 4)
            const msg = await this.pauseHere(
              `Runtime Agent error: ${err instanceof Error ? err.message : err}. Resume to retry, enter a message to send it instead, or stop.`
            )
            if (msg?.trim()) {
              // the user takes this turn's decision: send their message next
              decision = {
                action: 'send_message',
                message: msg,
                reasoning: 'The user provided a direct message after a Runtime Agent error',
                progressNote: `iter${this.state.iteration}: user override after agent error`
              }
              break
            }
            // resumed without message → retry DECIDE with the same screenshot
            this.setPhase('DECIDE')
          }
        }
        record.decision = decision
        this.emit()

        switch (decision.action) {
          case 'stop_success':
            return this.finish('success')
          case 'stop_failure':
            return this.finish('failure')
          case 'pause_for_human': {
            const msg = await this.pauseHere(
              `Runtime Agent requested human input: ${decision.reasoning}`
            )
            if (msg?.trim()) {
              nextMessage = msg
            } else {
              // resumed without message — let the agent look again next iteration
              nextMessage =
                decision.message?.trim() || 'Please continue. (Resumed after human intervention.)'
            }
            break
          }
          case 'send_message':
            nextMessage = decision.message ?? ''
            break
        }
      }
    } catch (err) {
      if (err instanceof AbortedError) return this.finish('kill_switch')
      if (err instanceof InterruptedError) return this.finish('user_stop')
      this.log(`engine error: ${err instanceof Error ? err.message : err}`)
      // automation errors: land in PAUSED-like terminal state, reason automation_error
      return this.finish('automation_error')
    }
  }

  private finish(reason: EndReason): RunState {
    this.state.endReason = reason
    this.state.endedAt = new Date().toISOString()
    this.setPhase(reason === 'kill_switch' ? 'ABORTED' : 'DONE')
    return this.state
  }
}
