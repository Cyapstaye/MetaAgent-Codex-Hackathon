import { useState } from 'react'
import IterationTimeline from '../components/IterationTimeline'
import { api } from '../lib/api'
import type { RunState } from '../../../shared/schemas'

function phaseChipClass(state: RunState | null): string {
  if (!state) return ''
  if (state.phase === 'PAUSED') return 'paused'
  if (state.phase === 'DONE') return 'done'
  if (state.phase === 'ABORTED') return 'aborted'
  return 'running'
}

function endReasonLabel(state: RunState): string {
  switch (state.endReason) {
    case 'success':
      return '✅ Success — completion criteria met'
    case 'failure':
      return '❌ Failed — stop condition met'
    case 'max_iterations':
      return '⏹ Iteration limit reached'
    case 'user_stop':
      return '⏹ Stopped by user'
    case 'kill_switch':
      return '🛑 Stopped by kill switch'
    case 'automation_error':
      return '⚠️ Stopped by automation error'
    default:
      return String(state.endReason ?? '')
  }
}

export default function Run({ runState }: { runState: RunState | null }): React.JSX.Element {
  const [dryRun, setDryRun] = useState(false)
  const [semiAuto, setSemiAuto] = useState(false)
  const [showWarning, setShowWarning] = useState(false)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [startError, setStartError] = useState<string | null>(null)
  const [approveText, setApproveText] = useState('')
  const [resumeText, setResumeText] = useState('')

  // derive the approval draft from a newly proposed message (render-phase sync)
  const [lastPending, setLastPending] = useState<string | null>(null)
  if (runState?.pendingMessage != null && runState.pendingMessage !== lastPending) {
    setLastPending(runState.pendingMessage)
    setApproveText(runState.pendingMessage)
  }

  const beginCountdown = (): void => {
    setShowWarning(false)
    setCountdown(3)
    let n = 3
    const iv = setInterval(() => {
      n -= 1
      if (n <= 0) {
        clearInterval(iv)
        setCountdown(null)
        void api.runStart({ dryRun, semiAuto }).then((r) => {
          if (!r.ok) setStartError(r.error ?? 'Failed to start')
        })
      } else {
        setCountdown(n)
      }
    }, 1000)
  }

  const running = runState !== null && runState.phase !== 'DONE' && runState.phase !== 'ABORTED'
  const finished = runState !== null && (runState.phase === 'DONE' || runState.phase === 'ABORTED')
  const awaitingApproval = runState?.phase === 'PAUSED' && runState.pendingMessage !== null
  const pausedForHuman = runState?.phase === 'PAUSED' && runState.pendingMessage === null

  const durationSec =
    runState?.startedAt && runState?.endedAt
      ? Math.round((Date.parse(runState.endedAt) - Date.parse(runState.startedAt)) / 1000)
      : null

  return (
    <div className="run-view">
      <div className="run-toolbar">
        <span className={`phase-chip ${phaseChipClass(runState)}`}>
          {runState?.phase ?? 'IDLE'}
        </span>
        <span className="iter">
          {runState
            ? `iteration ${runState.iteration}/${runState.maxIterations}` +
              (runState.dryRun ? ' · dry-run' : '') +
              (runState.semiAuto ? ' · semi-auto' : '')
            : 'Idle'}
        </span>
        <span className="spacer" />
        {!running && (
          <>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
              />
              Dry run
            </label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={semiAuto}
                onChange={(e) => setSemiAuto(e.target.checked)}
              />
              Semi-auto (approve each message)
            </label>
            <button className="primary" onClick={() => setShowWarning(true)}>
              {finished ? 'Run Again' : 'Run Loop'}
            </button>
          </>
        )}
        {running && (
          <>
            {runState?.phase !== 'PAUSED' ? (
              <button onClick={() => void api.runPause()}>Pause</button>
            ) : (
              !awaitingApproval && <button onClick={() => void api.runResume()}>Resume</button>
            )}
            <button className="danger" onClick={() => void api.runStop()}>
              Stop
            </button>
          </>
        )}
      </div>

      {running && !runState?.dryRun && (
        <div className="killswitch-banner">
          🛑 Do not use the mouse or keyboard on this display while the loop is running. Emergency
          stop: <b>⌘⇧Esc</b>, or move the mouse to the top-left corner of the screen.
        </div>
      )}

      {startError && (
        <div className="pause-banner">
          ⚠️ {startError}{' '}
          <button style={{ marginLeft: 8 }} onClick={() => setStartError(null)}>
            Close
          </button>
        </div>
      )}

      {pausedForHuman && (
        <div className="pause-banner">
          ⏸ {runState?.pauseReason ?? 'Paused'}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <input
              style={{ flex: 1 }}
              placeholder="Optional: enter a message to send to the harness, then resume"
              value={resumeText}
              onChange={(e) => setResumeText(e.target.value)}
            />
            <button
              className="primary"
              onClick={() => {
                void api.runResume(resumeText.trim() || undefined)
                setResumeText('')
              }}
            >
              Resume
            </button>
          </div>
        </div>
      )}

      {finished && runState && (
        <div className="summary-box">
          <h2>Run Summary</h2>
          <div>{endReasonLabel(runState)}</div>
          <div className="hint" style={{ marginTop: 6 }}>
            {runState.history.length} total iterations
            {durationSec !== null && ` · ${Math.floor(durationSec / 60)}m ${durationSec % 60}s`}
          </div>
          <div className="ledger">
            {runState.history
              .map(
                (h) =>
                  `iter${h.iteration}: ${h.decision?.progressNote ?? h.decision?.action ?? '—'}`
              )
              .join('\n')}
          </div>
        </div>
      )}

      {runState && <IterationTimeline history={runState.history} />}

      {awaitingApproval && (
        <div className="approve-box">
          <b>Semi-auto:</b> Review or edit the message below, then approve it to send.
          <textarea value={approveText} onChange={(e) => setApproveText(e.target.value)} />
          <div className="row">
            <button className="danger" onClick={() => void api.runStop()}>
              Stop
            </button>
            <button
              className="primary"
              disabled={!approveText.trim()}
              onClick={() => void api.runApprove(approveText)}
            >
              Approve & Send
            </button>
          </div>
        </div>
      )}

      {showWarning && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3>⚠️ Screen Control Warning</h3>
            <p>
              LoopPilot will inject mouse clicks and keystrokes on this screen while the loop runs.
              Do not use the mouse or keyboard on that display during execution.
              <br />
              <br />
              Emergency stop: <b>⌘⇧Esc</b>
              {dryRun && (
                <>
                  <br />
                  <br />
                  (Dry run: records logs only without real input injection)
                </>
              )}
            </p>
            <div className="row">
              <button onClick={() => setShowWarning(false)}>Cancel</button>
              <button className="primary" onClick={beginCountdown}>
                I Understand — Start
              </button>
            </div>
          </div>
        </div>
      )}

      {countdown !== null && (
        <div className="modal-backdrop">
          <div className="modal" style={{ textAlign: 'center' }}>
            <p>Loop starts in</p>
            <div className="countdown">{countdown}</div>
            <p>Bring the harness window to the front</p>
          </div>
        </div>
      )}
    </div>
  )
}
