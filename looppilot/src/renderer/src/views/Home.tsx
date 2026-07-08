import type { SavedLoop } from '../../../shared/schemas'

interface HomeProps {
  loops: SavedLoop[]
  onNewLoop: () => void
  onRerun: (loop: SavedLoop) => void
  onDuplicate: (loop: SavedLoop) => void
  onDelete: (loop: SavedLoop) => void
}

function lastRunLabel(loop: SavedLoop): string {
  if (!loop.lastRun) return 'No run history'
  const r = loop.lastRun
  const reason = r.endReason ?? r.phase
  const label =
    reason === 'success'
      ? '✅ Success'
      : reason === 'failure'
        ? '❌ Failed'
        : reason === 'max_iterations'
          ? '⏹ Iteration limit'
          : `⏹ ${reason}`
  return `Last run: ${label} · ${r.history.length} iterations`
}

export default function Home({
  loops,
  onNewLoop,
  onRerun,
  onDuplicate,
  onDelete
}: HomeProps): React.JSX.Element {
  return (
    <div className="home">
      <h1>LoopPilot</h1>
      <div className="subtitle">
        Run loops against any AI harness on your screen by clicking, pasting, and sending for you.
      </div>
      <button className="primary" onClick={onNewLoop}>
        + New Loop
      </button>
      {loops.length === 0 ? (
        <div className="empty-state">
          No saved loops yet. Create your first loop with &quot;New Loop&quot;.
        </div>
      ) : (
        <div className="loop-grid">
          {loops.map((loop) => (
            <div className="loop-card" key={loop.id}>
              <h3>{loop.spec.title || loop.spec.objective || '(Untitled)'}</h3>
              <div className="meta">{loop.spec.harness.name || 'No harness selected'}</div>
              <div className="meta">{lastRunLabel(loop)}</div>
              <div className="actions">
                <button className="primary" onClick={() => onRerun(loop)} disabled={!loop.mapping}>
                  Run Again
                </button>
                <button onClick={() => onDuplicate(loop)}>Duplicate & Edit</button>
                <button className="danger" onClick={() => onDelete(loop)}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
