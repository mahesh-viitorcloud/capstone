import { useState } from 'react'
import { Send, X } from 'lucide-react'
import type { BoardView, DraftStory, PushResult } from '../types'

export function BoardPushModal({
  board,
  stories,
  pending,
  result,
  onClose,
  onPush,
}: {
  board: BoardView
  stories: DraftStory[]
  pending: boolean
  result: PushResult | null
  onClose: () => void
  onPush: (storyIds: string[]) => void
}) {
  const [selected, setSelected] = useState<string[]>(stories.map((story) => story.id))

  function toggle(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  }

  return (
    <div className="modal-layer">
      <button type="button" className="backdrop" aria-label="Close push dialog" onClick={onClose} />
      <section className="modal" role="dialog" aria-labelledby="push-title">
        <header className="modal-head">
          <div>
            <p className="eyebrow">Jira · {board.siteLabel}</p>
            <h2 id="push-title">Push to {board.projectKey}</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        <p className="muted">
          Approved issues are sent through the ticketing MCP server and stored on the local mock board for {board.projectKey}.
          Atlassian is not called.
        </p>
        <ul className="push-list">
          {stories.map((story) => (
            <li key={story.id}>
              <label>
                <input type="checkbox" checked={selected.includes(story.id)} onChange={() => toggle(story.id)} />
                <span className="key">{story.issueKey}</span>
                <span>{story.title}</span>
                <span className="points">{story.storyPoints}</span>
              </label>
              <pre>{preview(story)}</pre>
            </li>
          ))}
        </ul>
        {result ? (
          <div className="push-result">
            {result.created.length > 0 ? (
              <p>{result.created.map((item) => item.issueKey).join(', ')} recorded on the board.</p>
            ) : null}
            {result.failed.length > 0 ? (
              <ul>
                {result.failed.map((item) => (
                  <li key={item.storyId}>
                    {item.title}: {item.reason}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        <footer className="modal-foot">
          <button type="button" className="btn quiet" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={pending || selected.length === 0}
            onClick={() => onPush(selected)}
          >
            <Send size={14} />
            {pending ? 'Pushing…' : `Push ${selected.length}`}
          </button>
        </footer>
      </section>
    </div>
  )
}

function preview(story: DraftStory): string {
  return [
    `summary: ${story.title}`,
    `issuetype: ${story.issueType}`,
    `priority: ${story.priority}`,
    `story points: ${story.storyPoints}`,
    story.userStory,
  ].join('\n')
}
