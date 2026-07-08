import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { PreflightStatus } from '../../../shared/types'

interface Item {
  key: keyof Omit<PreflightStatus, 'ok'>
  title: string
  fix: React.ReactNode
}

const ITEMS: Item[] = [
  {
    key: 'cliclickInstalled',
    title: 'Install cliclick (mouse and keyboard injection)',
    fix: (
      <>
        In Terminal: <code>brew install cliclick</code>
      </>
    )
  },
  {
    key: 'accessibilityGranted',
    title: 'Accessibility permission — keyboard input',
    fix: (
      <a
        href="#"
        onClick={(e) => {
          e.preventDefault()
          window.open(
            'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
          )
        }}
        style={{ color: 'var(--accent)' }}
      >
        Open System Settings → Privacy & Security → Accessibility
      </a>
    )
  },
  {
    key: 'screenRecordingGranted',
    title: 'Screen Recording permission — output capture',
    fix: (
      <a
        href="#"
        onClick={(e) => {
          e.preventDefault()
          window.open(
            'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
          )
        }}
        style={{ color: 'var(--accent)' }}
      >
        Open System Settings → Privacy & Security → Screen Recording
      </a>
    )
  },
  {
    key: 'apiKeySet',
    title: 'OpenAI API key',
    fix: <>Add your key from Settings in the top-right corner.</>
  }
]

export default function Preflight({
  onAllOk,
  onSkip
}: {
  onAllOk: () => void
  onSkip: () => void
}): React.JSX.Element {
  const [status, setStatus] = useState<PreflightStatus | null>(null)
  const [checking, setChecking] = useState(false)

  const check = useCallback(async (): Promise<void> => {
    setChecking(true)
    const s = await api.preflightCheck()
    setStatus(s)
    setChecking(false)
    if (s.ok) onAllOk()
  }, [onAllOk])

  useEffect(() => {
    let alive = true
    void api.preflightCheck().then((s) => {
      if (!alive) return
      setStatus(s)
      if (s.ok) onAllOk()
    })
    return () => {
      alive = false
    }
    // initial check only — re-checks go through the button
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="settings">
      <h2>Preflight Check</h2>
      <div className="hint" style={{ marginBottom: 8 }}>
        These items must be ready before LoopPilot can run loops.
      </div>
      <div className="preflight-list">
        {ITEMS.map((item) => {
          const ok = status ? status[item.key] : null
          return (
            <div className="preflight-item" key={item.key}>
              <span className="status-dot">{ok === null ? '⏳' : ok ? '✅' : '❌'}</span>
              <div>
                <div>{item.title}</div>
                {ok === false && <div className="fix">{item.fix}</div>}
              </div>
            </div>
          )
        })}
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        <button className="primary" onClick={() => void check()} disabled={checking}>
          Check Again
        </button>
        <button onClick={onSkip}>Later (plan only)</button>
      </div>
    </div>
  )
}
