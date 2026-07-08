import { useState } from 'react'
import { api } from '../lib/api'
import type { AutomationTestRequest } from '../../../shared/types'

export default function DevBench(): React.JSX.Element {
  const [clickX, setClickX] = useState('200')
  const [clickY, setClickY] = useState('200')
  const [pasteText, setPasteText] = useState('Multiline paste test\nline 2: English\nline 3 OK')
  const [capX, setCapX] = useState('100')
  const [capY, setCapY] = useState('100')
  const [capW, setCapW] = useState('400')
  const [capH, setCapH] = useState('300')
  const [captureImg, setCaptureImg] = useState<string | null>(null)
  const [log, setLog] = useState<string[]>([])

  const run = async (req: AutomationTestRequest, label: string): Promise<void> => {
    setLog((l) => [`▶ ${label}…`, ...l].slice(0, 20))
    const res = await api.automationTest(req)
    if (res.ok) {
      let extra = ''
      if (res.cursor) extra = ` cursor=(${res.cursor.x}, ${res.cursor.y})`
      if (res.imageBase64) {
        setCaptureImg(res.imageBase64)
        extra = ` ${Math.round(res.imageBase64.length * 0.75)} bytes`
      }
      setLog((l) => [`✅ ${label} ok${extra}`, ...l].slice(0, 20))
    } else {
      setLog((l) => [`❌ ${label}: ${res.error}`, ...l].slice(0, 20))
    }
  }

  return (
    <div className="devbench">
      <h2>DevBench — Automation Primitive Smoke Tests</h2>

      <div className="bench-block">
        <h4>Click (runs after 3 seconds — bring the target window forward)</h4>
        <div className="row">
          <label>x</label>
          <input style={{ width: 80 }} value={clickX} onChange={(e) => setClickX(e.target.value)} />
          <label>y</label>
          <input style={{ width: 80 }} value={clickY} onChange={(e) => setClickY(e.target.value)} />
          <button
            onClick={() =>
              setTimeout(
                () => void run({ kind: 'click', x: Number(clickX), y: Number(clickY) }, 'click'),
                3000
              )
            }
          >
            Click After 3s
          </button>
          <button onClick={() => void run({ kind: 'cursorPos' }, 'cursorPos')}>
            Cursor Position
          </button>
        </div>
      </div>

      <div className="bench-block">
        <h4>Paste Text (runs after 3 seconds — focus the target input first)</h4>
        <textarea
          rows={3}
          style={{ width: '100%' }}
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
        />
        <div className="row" style={{ marginTop: 8 }}>
          <button
            onClick={() =>
              setTimeout(() => void run({ kind: 'paste', text: pasteText }, 'paste'), 3000)
            }
          >
            Paste After 3s
          </button>
          <button
            onClick={() =>
              setTimeout(() => void run({ kind: 'selectAllAndDelete' }, '⌘A+Delete'), 3000)
            }
          >
            Select All + Delete After 3s
          </button>
          <button onClick={() => setTimeout(() => void run({ kind: 'pressEnter' }, 'Enter'), 3000)}>
            Enter After 3s
          </button>
        </div>
      </div>

      <div className="bench-block">
        <h4>Capture Region</h4>
        <div className="row">
          {(
            [
              ['x', capX, setCapX],
              ['y', capY, setCapY],
              ['w', capW, setCapW],
              ['h', capH, setCapH]
            ] as const
          ).map(([label, val, set]) => (
            <span key={label} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <label>{label}</label>
              <input style={{ width: 70 }} value={val} onChange={(e) => set(e.target.value)} />
            </span>
          ))}
          <button
            onClick={() =>
              void run(
                {
                  kind: 'captureRegion',
                  x: Number(capX),
                  y: Number(capY),
                  w: Number(capW),
                  h: Number(capH)
                },
                'captureRegion'
              )
            }
          >
            Capture
          </button>
        </div>
        {captureImg && (
          <img
            className="capture-preview"
            src={`data:image/png;base64,${captureImg}`}
            alt="capture preview"
          />
        )}
      </div>

      <div className="bench-log">{log.join('\n')}</div>
    </div>
  )
}
