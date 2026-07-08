import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { DEFAULT_MODEL, MODEL_OPTIONS } from '../../../shared/models'

interface SettingsModalProps {
  onClose: () => void
}

export default function SettingsModal({ onClose }: SettingsModalProps): React.JSX.Element {
  const [apiKey, setApiKey] = useState('')
  const [model, setModel] = useState(DEFAULT_MODEL)
  const [redactLogs, setRedactLogs] = useState(false)
  const [hasApiKey, setHasApiKey] = useState(false)
  const [apiKeySource, setApiKeySource] = useState<'environment' | 'saved' | 'none'>('none')
  const [status, setStatus] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void api.getSettings().then((s) => {
      setModel(s.model)
      setRedactLogs(s.redactLogs)
      setHasApiKey(s.hasApiKey)
      setApiKeySource(s.apiKeySource)
    })
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const save = async (): Promise<void> => {
    setBusy(true)
    setStatus({ kind: 'info', text: 'Saving...' })
    try {
      const view = await api.setSettings({
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        model,
        redactLogs
      })
      setHasApiKey(view.hasApiKey)
      setApiKeySource(view.apiKeySource)
      setApiKey('')
      setStatus({ kind: 'info', text: 'Validating API key...' })
      const ping = await api.testApiKey()
      setStatus(
        ping.ok
          ? { kind: 'ok', text: 'Saved · API key validated' }
          : { kind: 'err', text: `Saved · validation failed: ${ping.error}` }
      )
    } catch (err) {
      setStatus({ kind: 'err', text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal settings-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Settings"
      >
        <div className="settings-modal-header">
          <h3>Settings</h3>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="form-row">
          <label>
            OpenAI API Key{' '}
            {hasApiKey && (
              <span style={{ color: 'var(--green)' }}>
                · {apiKeySource === 'environment' ? 'using environment key' : 'using saved key'}
              </span>
            )}
          </label>
          <input
            type="password"
            placeholder={hasApiKey ? '(configured — enter a new key to replace it)' : 'sk-...'}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
          <div className="hint">
            Environment variable <code>OPENAI_API_KEY</code> takes precedence over the saved key.
            Saved keys are encrypted with safeStorage.
          </div>
        </div>
        <div className="form-row">
          <label>Model</label>
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            {MODEL_OPTIONS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', flexDirection: 'row' }}>
            <input
              type="checkbox"
              checked={redactLogs}
              onChange={(e) => setRedactLogs(e.target.checked)}
              style={{ width: 'auto' }}
            />
            Redact raw message text from logs
          </label>
        </div>

        {status && (
          <div
            className={`hint ${status.kind === 'ok' ? 'ok' : status.kind === 'err' ? 'err' : ''}`}
            style={{ marginBottom: 12 }}
          >
            {status.text}
          </div>
        )}

        <div className="row">
          <button onClick={onClose}>Close</button>
          <button className="primary" onClick={save} disabled={busy}>
            Save & Validate
          </button>
        </div>
      </div>
    </div>
  )
}
