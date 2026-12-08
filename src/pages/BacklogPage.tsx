import { useState } from 'react'
import { Send } from 'lucide-react'
import { BoardPushModal } from '../components/BoardPushModal'
import { IssueDrawer } from '../components/IssueDrawer'
import { StoryReviewTable } from '../components/StoryReviewTable'
import { useActiveClient } from '../context/ActiveClientContext'
import { useDraft } from '../context/DraftContext'
import { useBulk, usePatchStory, usePush, useRegenerate, useSprint, useStories } from '../hooks/useWorkspace'
import type { DraftStory, PushResult } from '../types'

type Filter = 'all' | DraftStory['status']

export function BacklogPage() {
  const { project, client, projectId } = useActiveClient()
  const { documentId } = useDraft()
  const storiesQuery = useStories(projectId, documentId || undefined)
  const sprint = useSprint(projectId)
  const patch = usePatchStory(projectId)
  const regen = useRegenerate(projectId)
  const bulk = useBulk(projectId)
  const push = usePush(projectId)
  const [filter, setFilter] = useState<Filter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [pushOpen, setPushOpen] = useState(false)
  const [result, setResult] = useState<PushResult | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const stories = storiesQuery.data ?? []
  const visible = stories.filter((story) => (filter === 'all' ? true : story.status === filter))
  const selected = stories.find((story) => story.id === selectedId) ?? null
  const approved = stories.filter((story) => story.status === 'approved')
  const points = approved.reduce((sum, story) => sum + story.storyPoints, 0)
  const hours = client?.estimationScale === 'hours'
  const drafts = stories.filter((story) => story.status === 'draft').map((story) => story.id)

  return (
    <section>
      <header className="backlog-head">
        <div>
          <p className="eyebrow">{project?.board.siteLabel}</p>
          <h1>Work tickets</h1>
        </div>
        <div className="backlog-actions">
          <p className="summary-chip">
            Approved <strong>{approved.length}</strong> · {hours ? `${points * 6} h` : `${points} pts`}
          </p>
          <button type="button" className="btn quiet" disabled={drafts.length === 0 || bulk.isPending} onClick={() => bulk.mutate({ action: 'approve', storyIds: drafts })}>
            Approve drafts
          </button>
          <button type="button" className="btn primary" disabled={approved.length === 0} onClick={() => { setResult(null); setPushOpen(true) }}>
            <Send size={14} />
            Push approved ({approved.length})
          </button>
        </div>
      </header>
      {sprint.data ? (
        <p className="sprint-strip">
          {sprint.data.sprintName} · {sprint.data.state} · {sprint.data.completedTickets}/{sprint.data.totalTickets} done ·{' '}
          {sprint.data.completedPoints}/{sprint.data.committedPoints} points
        </p>
      ) : null}
      {sprint.isError ? <p className="form-error">Sprint status is unavailable.</p> : null}
      <div className="filters">
        {(['all', 'draft', 'approved', 'pushed'] as const).map((item) => (
          <button key={item} type="button" className={filter === item ? 'chip on' : 'chip'} onClick={() => setFilter(item)}>
            {item} ({item === 'all' ? stories.length : stories.filter((story) => story.status === item).length})
          </button>
        ))}
      </div>
      {storiesQuery.isLoading ? <p className="muted">Loading tickets for this draft…</p> : null}
      {storiesQuery.isLoading ? null : (
      <StoryReviewTable
        stories={visible}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onToggleApproval={(story) =>
          patch.mutate({
            storyId: story.id,
            patch: { status: story.status === 'approved' ? 'draft' : 'approved' },
          })
        }
      />
      )}
      {selected ? (
        <IssueDrawer
          story={selected}
          saving={patch.isPending || regen.isPending}
          onClose={() => setSelectedId(null)}
          onSave={(next) => patch.mutate({ storyId: selected.id, patch: next })}
          onRegenerate={(note) => regen.mutate({ storyId: selected.id, note })}
        />
      ) : null}
      {pushOpen && project ? (
        <BoardPushModal
          board={project.board}
          stories={approved}
          pending={push.isPending}
          result={result}
          onClose={() => setPushOpen(false)}
          onPush={(storyIds) =>
            push.mutate(storyIds, {
              onSuccess: (next) => {
                setResult(next)
                setToast(
                  next.failed.length > 0
                    ? `${next.created.length} pushed, ${next.failed.length} need another look.`
                    : `${next.created.length} ${next.created.length === 1 ? 'issue is' : 'issues are'} on the board.`,
                )
              },
            })
          }
        />
      ) : null}
      {toast ? <p className="toast" role="status">{toast}</p> : null}
    </section>
  )
}
