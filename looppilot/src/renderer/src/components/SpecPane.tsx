import { useEffect, useRef, useState } from 'react'
import type { LoopSpec } from '../../../shared/schemas'

interface SpecPaneProps {
  spec: LoopSpec
  onConfirm: () => void
  confirmDisabled?: boolean
}

interface SectionProps {
  id: string
  title: string
  highlighted: Set<string>
  children: React.ReactNode
}

function Section({ id, title, highlighted, children }: SectionProps): React.JSX.Element {
  return (
    <div className={`spec-section${highlighted.has(id) ? ' highlight' : ''}`}>
      <h4>{title}</h4>
      {children}
    </div>
  )
}

function Value({ text, placeholder }: { text: string; placeholder: string }): React.JSX.Element {
  return text.trim() ? (
    <div className="value">{text}</div>
  ) : (
    <div className="value empty">{placeholder}</div>
  )
}

/** Section keys whose content changed between two specs — drives the 1.5s highlight. */
function changedSections(prev: LoopSpec, next: LoopSpec): string[] {
  const changed: string[] = []
  const cmp = (id: string, a: unknown, b: unknown): void => {
    if (JSON.stringify(a) !== JSON.stringify(b)) changed.push(id)
  }
  cmp('title', prev.title, next.title)
  cmp('objective', prev.objective, next.objective)
  cmp('harness', prev.harness, next.harness)
  cmp('kickoff', prev.loop.kickoffMessage, next.loop.kickoffMessage)
  cmp('strategy', prev.loop.messageStrategy, next.loop.messageStrategy)
  cmp('completion', prev.loop.completionCriteria, next.loop.completionCriteria)
  cmp(
    'stop',
    [prev.loop.stopConditions, prev.loop.humanEscalation],
    [next.loop.stopConditions, next.loop.humanEscalation]
  )
  cmp('iterations', prev.loop.maxIterations, next.loop.maxIterations)
  cmp('wait', prev.waitStrategy, next.waitStrategy)
  return changed
}

export default function SpecPane({
  spec,
  onConfirm,
  confirmDisabled
}: SpecPaneProps): React.JSX.Element {
  const [highlighted, setHighlighted] = useState<Set<string>>(new Set())
  const prevSpec = useRef<LoopSpec>(spec)

  useEffect(() => {
    const changed = changedSections(prevSpec.current, spec)
    prevSpec.current = spec
    if (changed.length === 0) return
    setHighlighted(new Set(changed))
    const t = setTimeout(() => setHighlighted(new Set()), 1500)
    return () => clearTimeout(t)
  }, [spec])

  const { harness, loop, waitStrategy } = spec

  return (
    <div className="spec-pane">
      <div className="spec-header">
        <div>
          <div className="spec-eyebrow">Planning</div>
          <h2>Loop Spec</h2>
        </div>
        <span className={`badge ${spec.status}`}>{spec.status}</span>
      </div>
      <div className="spec-body">
        <Section id="title" title="Title" highlighted={highlighted}>
          <Value text={spec.title} placeholder="Generated automatically as you chat" />
        </Section>
        <Section id="objective" title="Objective" highlighted={highlighted}>
          <Value text={spec.objective} placeholder="What the loop should accomplish" />
        </Section>
        <Section id="harness" title="Harness" highlighted={highlighted}>
          {harness.name.trim() ? (
            <>
              <div className="value">{harness.name}</div>
              <div className="spec-kv" style={{ marginTop: 6 }}>
                <span className="pill">{harness.type}</span>
                <span className="pill">
                  Send: {harness.sendMethod === 'enter' ? 'Enter key' : 'button click'}
                </span>
              </div>
              {harness.notes.trim() && (
                <div
                  className="value"
                  style={{ marginTop: 6, fontSize: 13, color: 'var(--text-dim)' }}
                >
                  {harness.notes}
                </div>
              )}
            </>
          ) : (
            <div className="value empty">Which app or terminal to control</div>
          )}
        </Section>
        <Section id="kickoff" title="Kickoff Message" highlighted={highlighted}>
          <Value text={loop.kickoffMessage} placeholder="The first message to send" />
        </Section>
        <Section id="strategy" title="Message Strategy" highlighted={highlighted}>
          <Value
            text={loop.messageStrategy}
            placeholder="How follow-up messages are written each iteration"
          />
        </Section>
        <Section id="completion" title="Completion Criteria" highlighted={highlighted}>
          <Value
            text={loop.completionCriteria}
            placeholder="What output means the loop succeeded"
          />
        </Section>
        <Section id="stop" title="Stop Conditions / Human Escalation" highlighted={highlighted}>
          {loop.stopConditions.length > 0 || loop.humanEscalation.trim() ? (
            <>
              {loop.stopConditions.length > 0 && (
                <ul>
                  {loop.stopConditions.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              )}
              {loop.humanEscalation.trim() && (
                <div className="value" style={{ marginTop: 6 }}>
                  ⏸ {loop.humanEscalation}
                </div>
              )}
            </>
          ) : (
            <div className="value empty">When to stop or hand control back to you</div>
          )}
        </Section>
        <Section id="iterations" title="Iteration Limit" highlighted={highlighted}>
          <div className="value">{loop.maxIterations} iterations</div>
        </Section>
        <Section id="wait" title="Wait Strategy" highlighted={highlighted}>
          <div className="spec-kv">
            <span className="pill">poll {waitStrategy.pollMs}ms</span>
            <span className="pill">stable {waitStrategy.stabilitySeconds}s</span>
            <span className="pill">min wait {waitStrategy.minWaitSeconds}s</span>
            <span className="pill">timeout {waitStrategy.timeoutSeconds}s</span>
          </div>
        </Section>
      </div>
      <div className="spec-footer">
        <button
          className="primary"
          disabled={spec.status !== 'ready' || confirmDisabled}
          onClick={onConfirm}
        >
          Confirm Plan
        </button>
      </div>
    </div>
  )
}
