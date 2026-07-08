import { useState } from 'react'
import MappingVerifyCard from '../components/MappingVerifyCard'
import { api } from '../lib/api'
import type { LoopSpec } from '../../../shared/schemas'
import type { DisplayInfo, MappingDonePayload } from '../../../shared/types'

interface MappingViewProps {
  spec: LoopSpec
  displays: DisplayInfo[]
  result: MappingDonePayload | null
  onRunLoop: () => void
}

export default function MappingView({
  spec,
  displays,
  result,
  onRunLoop
}: MappingViewProps): React.JSX.Element {
  const [displayId, setDisplayId] = useState<number>(
    result?.mapping.displayId ?? displays.find((d) => d.primary)?.id ?? displays[0]?.id ?? 1
  )
  const [starting, setStarting] = useState(false)

  const start = async (only?: 'composer' | 'send' | 'output'): Promise<void> => {
    setStarting(true)
    await api.mappingStart(displayId, only)
    setStarting(false)
  }

  const needsSend = spec.harness.sendMethod === 'click'

  return (
    <div className="mapping-verify">
      <h2>Screen Mapping</h2>
      <div className="subtitle">
        Select the{' '}
        {needsSend ? 'input field, send button, and output area' : 'input field and output area'} on
        the harness screen. When mapping starts, this window hides and a full-screen overlay
        appears.
      </div>

      {!result && (
        <div>
          {displays.length > 1 && (
            <div className="form-row" style={{ maxWidth: 360 }}>
              <label>Target Display</label>
              <select value={displayId} onChange={(e) => setDisplayId(Number(e.target.value))}>
                {displays.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label} ({d.bounds.width}×{d.bounds.height}){d.primary ? ' · primary' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button className="primary" onClick={() => void start()} disabled={starting}>
            Start Mapping
          </button>
        </div>
      )}

      {result && (
        <>
          <div className="verify-cards">
            <MappingVerifyCard
              title="1. Input Field (Composer) — is this correct?"
              imageBase64={result.verifyCrops.composer}
              coordsLabel={`(${result.mapping.composerPoint.x}, ${result.mapping.composerPoint.y})`}
              onRemap={() => void start('composer')}
            />
            {needsSend && result.verifyCrops.send && result.mapping.sendPoint && (
              <MappingVerifyCard
                title="2. Send Button — is this correct?"
                imageBase64={result.verifyCrops.send}
                coordsLabel={`(${result.mapping.sendPoint.x}, ${result.mapping.sendPoint.y})`}
                onRemap={() => void start('send')}
              />
            )}
            <MappingVerifyCard
              title={needsSend ? '3. Output Area' : '2. Output Area'}
              imageBase64={result.verifyCrops.output}
              coordsLabel={`(${result.mapping.outputRegion.x}, ${result.mapping.outputRegion.y}) ${result.mapping.outputRegion.w}×${result.mapping.outputRegion.h}`}
              onRemap={() => void start('output')}
            />
          </div>
          <div className="mapping-actions">
            <button onClick={() => void start()}>Remap All</button>
            <button className="primary" onClick={onRunLoop}>
              Run Loop →
            </button>
          </div>
        </>
      )}
    </div>
  )
}
