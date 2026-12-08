import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { X } from 'lucide-react'
import type { DraftStory, IssueType, PriorityLevel } from '../types'
import { POINT_SCALE } from '../types'

export function IssueDrawer({
  story,
  saving,
  onClose,
  onSave,
  onRegenerate,
}: {
  story: DraftStory
  saving: boolean
  onClose: () => void
  onSave: (patch: Partial<DraftStory>) => void
  onRegenerate: (note: string) => void
}) {
  const [title, setTitle] = useState(story.title)
  const [userStory, setUserStory] = useState(story.userStory)
  const [criteria, setCriteria] = useState(story.acceptanceCriteria.join('\n'))
  const [points, setPoints] = useState(story.storyPoints)
  const [priority, setPriority] = useState<PriorityLevel>(story.priority)
  const [issueType, setIssueType] = useState<IssueType>(story.issueType)
  const [note, setNote] = useState('')
  const locked = story.status === 'pushed'

  useEffect(() => {
    setTitle(story.title)
    setUserStory(story.userStory)
    setCriteria(story.acceptanceCriteria.join('\n'))
    setPoints(story.storyPoints)
    setPriority(story.priority)
    setIssueType(story.issueType)
    setNote('')
  }, [story])

  function save(event: FormEvent) {
    event.preventDefault()
    onSave({
      title,
      userStory,
      acceptanceCriteria: criteria.split('\n').map((line) => line.trim()).filter(Boolean),
      storyPoints: points,
      priority,
      issueType,
    })
  }

  return (
    <div className="drawer-layer">
      <button type="button" className="backdrop" aria-label="Close issue" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-labelledby="issue-key">
        <header className="drawer-head">
          <div>
            <p id="issue-key" className="key-badge">
              {story.issueKey} · {issueType}
            </p>
            <p className="muted">{story.status}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        <form className="drawer-form" onSubmit={save}>
          <label>
            Summary
            <input value={title} disabled={locked} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <div className="split-fields">
            <label>
              Issue type
              <select value={issueType} disabled={locked} onChange={(event) => setIssueType(event.target.value as IssueType)}>
                <option>Story</option>
                <option>Task</option>
                <option>Bug</option>
              </select>
            </label>
            <label>
              Priority
              <select value={priority} disabled={locked} onChange={(event) => setPriority(event.target.value as PriorityLevel)}>
                <option>High</option>
                <option>Medium</option>
                <option>Low</option>
              </select>
            </label>
          </div>
          <label>
            Story points
            <select value={points} disabled={locked} onChange={(event) => setPoints(Number(event.target.value))}>
              {POINT_SCALE.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label>
            User story
            <textarea rows={4} value={userStory} disabled={locked} onChange={(event) => setUserStory(event.target.value)} />
          </label>
          <label>
            Acceptance criteria
            <textarea rows={5} value={criteria} disabled={locked} onChange={(event) => setCriteria(event.target.value)} />
          </label>
          <p className="fine">{story.rationale}</p>
          {story.assumptions.length > 0 ? (
            <ul className="fine-list">
              {story.assumptions.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : null}
          {story.externalTicketId ? <p className="fine">Board id {story.externalTicketId}</p> : null}
          {locked ? null : (
            <button className="btn primary" type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save issue'}
            </button>
          )}
        </form>
        {locked ? null : (
          <form
            className="regen"
            onSubmit={(event) => {
              event.preventDefault()
              onRegenerate(note)
              setNote('')
            }}
          >
            <label>
              Regenerate note
              <input
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Split this into frontend and backend tasks"
              />
            </label>
            <button className="btn quiet" type="submit" disabled={saving}>
              Apply note
            </button>
          </form>
        )}
      </aside>
    </div>
  )
}
