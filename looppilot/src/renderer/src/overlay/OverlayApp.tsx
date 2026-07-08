import { useCallback, useEffect, useMemo, useState } from 'react'

type StepKind = 'composer' | 'send' | 'output'

interface OverlayConfig {
  steps: StepKind[]
  displayBounds: { x: number; y: number; width: number; height: number }
}

const INSTRUCTIONS: Record<StepKind, string> = {
  composer: '1. Click the harness message input field',
  send: '2. Click the send button',
  output: '3. Drag over the area where harness responses appear'
}

interface DragRect {
  x1: number
  y1: number
  x2: number
  y2: number
}

export default function OverlayApp(): React.JSX.Element {
  const config = useMemo<OverlayConfig>(() => {
    try {
      return JSON.parse(decodeURIComponent(window.location.hash.slice(1)))
    } catch {
      return { steps: ['composer', 'output'], displayBounds: { x: 0, y: 0, width: 0, height: 0 } }
    }
  }, [])

  const [stepIdx, setStepIdx] = useState(0)
  const [drag, setDrag] = useState<DragRect | null>(null)
  const step: StepKind | undefined = config.steps[stepIdx]

  const toGlobal = useCallback(
    (clientX: number, clientY: number) => ({
      x: clientX + config.displayBounds.x,
      y: clientY + config.displayBounds.y
    }),
    [config]
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') void window.api.mappingCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const advance = (): void => setStepIdx((i) => i + 1)

  const onMouseDown = (e: React.MouseEvent): void => {
    if (!step) return
    if (step === 'output') {
      setDrag({ x1: e.clientX, y1: e.clientY, x2: e.clientX, y2: e.clientY })
    }
  }

  const onMouseMove = (e: React.MouseEvent): void => {
    if (drag) setDrag({ ...drag, x2: e.clientX, y2: e.clientY })
  }

  const onMouseUp = (e: React.MouseEvent): void => {
    if (!step) return
    if (step === 'output') {
      if (!drag) return
      const x = Math.min(drag.x1, e.clientX)
      const y = Math.min(drag.y1, e.clientY)
      const w = Math.abs(e.clientX - drag.x1)
      const h = Math.abs(e.clientY - drag.y1)
      setDrag(null)
      if (w < 20 || h < 20) return // ignore accidental clicks — need a real rectangle
      const g = toGlobal(x, y)
      window.api.mappingStep({ kind: 'output', x: g.x, y: g.y, w, h })
      advance()
    } else {
      const g = toGlobal(e.clientX, e.clientY)
      window.api.mappingStep({ kind: step, x: g.x, y: g.y })
      advance()
    }
  }

  const dragStyle = drag
    ? {
        left: Math.min(drag.x1, drag.x2),
        top: Math.min(drag.y1, drag.y2),
        width: Math.abs(drag.x2 - drag.x1),
        height: Math.abs(drag.y2 - drag.y1)
      }
    : null

  return (
    <div
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.25)',
        cursor: 'crosshair',
        userSelect: 'none'
      }}
    >
      <div
        style={{
          position: 'fixed',
          top: 24,
          left: '50%',
          transform: 'translateX(-50%)',
          background: 'rgba(16,18,22,0.92)',
          color: '#e6e9ef',
          border: '1px solid #5b8cff',
          borderRadius: 12,
          padding: '12px 24px',
          fontSize: 16,
          fontFamily: '-apple-system, BlinkMacSystemFont, sans-serif',
          pointerEvents: 'none',
          textAlign: 'center'
        }}
      >
        {step ? INSTRUCTIONS[step] : 'Finishing...'}
        <div style={{ fontSize: 12, color: '#9aa3b2', marginTop: 4 }}>
          Esc to cancel · {stepIdx + 1}/{config.steps.length}
        </div>
      </div>
      {dragStyle && (
        <div
          style={{
            position: 'fixed',
            ...dragStyle,
            border: '2px solid #5b8cff',
            background: 'rgba(91,140,255,0.15)',
            pointerEvents: 'none'
          }}
        />
      )}
    </div>
  )
}
