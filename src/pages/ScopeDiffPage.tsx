import { useNavigate } from 'react-router-dom'
import { useActiveClient } from '../context/ActiveClientContext'
import { useDraft } from '../context/DraftContext'
import { useDiff, useDraftFromDiff } from '../hooks/useWorkspace'

export function ScopeDiffPage() {
  const { projectId } = useActiveClient()
  const { documentId, document } = useDraft()
  const diff = useDiff(projectId, documentId || undefined)
  const draft = useDraftFromDiff(projectId, documentId || undefined)
  const navigate = useNavigate()
  const report = diff.data

  return (
    <section className="stack">
      <header>
        <p className="eyebrow">{document?.name ?? 'Requirement draft'}</p>
        <h1>What this draft contains</h1>
        <p className="lede">In-scope work, items left out, and questions still waiting on the client. Tickets are created only for the work in this draft, and they stay in draft until you approve them.</p>
      </header>
      {diff.isLoading ? <p className="muted">Reading this draft…</p> : null}
      {diff.isError ? <p className="form-error">{(diff.error as Error).message}</p> : null}
      {report ? (
        <ul className="diff-list">
          {report.changes.map((change) => (
            <li key={change.sectionId} className="diff-card">
              <div className="diff-head">
                <span className={`scope-badge ${change.changeKind}`}>{change.changeKind}</span>
                <strong>
                  {change.sectionId} · {change.heading}
                </strong>
                {change.requiresChangeOrder ? <span className="scope-badge ambiguous">Pending</span> : null}
              </div>
              <p>{change.summary}</p>
              {change.beforeText ? <p className="evidence">{change.beforeText}</p> : null}
              {change.afterText ? <p className="evidence">{change.afterText}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="backlog-actions">
        <button
          type="button"
          className="btn primary"
          disabled={!report || draft.isPending}
          onClick={() =>
            draft.mutate(undefined, {
              onSuccess: (result) => {
                if (result.added > 0) navigate('../tickets')
              },
            })
          }
        >
          {draft.isPending ? 'Creating drafts…' : 'Add missing tickets from this draft'}
        </button>
        {draft.isSuccess ? <p className="muted">{draft.data.added} new draft ticket(s).</p> : null}
        {draft.isError ? <p className="form-error">{(draft.error as Error).message}</p> : null}
      </div>
    </section>
  )
}
