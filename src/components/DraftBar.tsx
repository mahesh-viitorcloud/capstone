import { useActiveClient } from '../context/ActiveClientContext'
import { useDraft } from '../context/DraftContext'
import { useBrief, useStories } from '../hooks/useWorkspace'

export function DraftBar() {
  const { projectId } = useActiveClient()
  const { document, documents, documentId, setDocumentId } = useDraft()
  const brief = useBrief(projectId, documentId || undefined)
  const stories = useStories(projectId, documentId || undefined)
  const loading = Boolean(documentId) && (brief.isLoading || stories.isLoading)
  const rows = stories.data ?? []
  const drafts = rows.filter((story) => story.status === 'draft').length
  const approved = rows.filter((story) => story.status === 'approved').length
  const questions = brief.data?.openQuestions.length ?? 0
  const pending = [
    questions ? `${questions} open question${questions === 1 ? '' : 's'} to confirm` : '',
    drafts ? `${drafts} ticket${drafts === 1 ? '' : 's'} to approve` : '',
    approved ? `${approved} approved ticket${approved === 1 ? '' : 's'} to push` : '',
  ].filter(Boolean)

  if (documents.length === 0) {
    return <p className="draft-bar">Upload a requirement draft. Scope, questions, tickets, and the timeline stay empty until a draft is indexed.</p>
  }

  return (
    <div className="draft-bar">
      <label>
        Draft
        <select value={documentId} onChange={(event) => setDocumentId(event.target.value)} aria-label="Requirement draft">
          {documents.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <p>
        {loading
          ? `Loading ${document?.name ?? 'this draft'}…`
          : document
            ? pending.length > 0
              ? `Pending for ${document.name}: ${pending.join(' · ')}`
              : `Nothing is pending for ${document.name}.`
            : 'Choose a draft.'}
      </p>
    </div>
  )
}
