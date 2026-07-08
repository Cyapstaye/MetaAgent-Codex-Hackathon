import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { IterationRecord } from '../../../shared/schemas'

function Thumb({ path }: { path: string }): React.JSX.Element | null {
  const [img, setImg] = useState<string | null>(null)
  const [zoom, setZoom] = useState(false)
  useEffect(() => {
    let alive = true
    void api.readImage(path).then((b64) => {
      if (alive) setImg(b64)
    })
    return () => {
      alive = false
    }
  }, [path])
  if (!img) return null
  return (
    <>
      <img
        className="thumb"
        src={`data:image/png;base64,${img}`}
        alt="output capture"
        onClick={() => setZoom(true)}
      />
      {zoom && (
        <div className="modal-backdrop" onClick={() => setZoom(false)}>
          <div className="modal" style={{ maxWidth: '85vw' }}>
            <img src={`data:image/png;base64,${img}`} alt="output capture full" />
          </div>
        </div>
      )}
    </>
  )
}

export default function IterationTimeline({
  history
}: {
  history: IterationRecord[]
}): React.JSX.Element {
  return (
    <div className="timeline">
      {history.length === 0 && <div className="hint">No iterations yet.</div>}
      {history.map((h) => (
        <div className="iter-card" key={h.iteration}>
          <div className="iter-head">
            <span className="iter-num">Iteration {h.iteration}</span>
            {h.waitResult && <span>wait: {h.waitResult}</span>}
            {h.decision && <span>→ {h.decision.action}</span>}
          </div>
          <div className="sent">{h.sentMessage}</div>
          <div className="iter-body">
            {h.outputImagePath && <Thumb path={h.outputImagePath} />}
            {h.decision && (
              <div className="reasoning">
                <div>{h.decision.reasoning}</div>
                {h.decision.progressNote && (
                  <div style={{ marginTop: 6, fontStyle: 'italic' }}>
                    📎 {h.decision.progressNote}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
