import { Bookmark, Bug, CheckCircle2 } from 'lucide-react'
import type { DraftStory } from '../types'

export function StoryReviewTable({
  stories,
  selectedId,
  onSelect,
  onToggleApproval,
}: {
  stories: DraftStory[]
  selectedId: string | null
  onSelect: (id: string) => void
  onToggleApproval: (story: DraftStory) => void
}) {
  if (stories.length === 0) {
    return <p className="empty-row">No issues in this view.</p>
  }

  return (
    <div className="issue-table">
      {stories.map((story) => (
        <div
          key={story.id}
          className={story.id === selectedId ? 'issue-row selected' : 'issue-row'}
          onClick={() => onSelect(story.id)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') onSelect(story.id)
          }}
          role="button"
          tabIndex={0}
        >
          <TypeIcon type={story.issueType} />
          <span className="key">{story.issueKey}</span>
          <span className="issue-title">{story.title}</span>
          <PriorityMark level={story.priority} />
          <span className="points" title="Story points">
            {story.storyPoints}
          </span>
          <span className={`status-pill ${story.status}`}>{story.status}</span>
          {story.status === 'pushed' ? (
            <span className="spacer" />
          ) : (
            <button
              type="button"
              className={story.status === 'approved' ? 'btn tiny on' : 'btn tiny'}
              onClick={(event) => {
                event.stopPropagation()
                onToggleApproval(story)
              }}
            >
              {story.status === 'approved' ? 'Approved' : 'Approve'}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

function TypeIcon({ type }: { type: DraftStory['issueType'] }) {
  if (type === 'Task') return <CheckCircle2 size={16} className="type-icon task" aria-label="Task" />
  if (type === 'Bug') return <Bug size={16} className="type-icon bug" aria-label="Bug" />
  return <Bookmark size={16} className="type-icon story" aria-label="Story" />
}

function PriorityMark({ level }: { level: DraftStory['priority'] }) {
  return <span className={`priority ${level.toLowerCase()}`}>{level}</span>
}
