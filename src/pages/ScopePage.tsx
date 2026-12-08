import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../api/client'
import { ScopeChat } from '../components/ScopeChat'
import { useActiveClient } from '../context/ActiveClientContext'
import { useDraft } from '../context/DraftContext'
import { useAsk, useBrief, useMessages, useStoryFromAnswer } from '../hooks/useWorkspace'

export function ScopePage() {
  const { projectId } = useActiveClient()
  const { documentId } = useDraft()
  const messages = useMessages(projectId, documentId || undefined)
  const brief = useBrief(projectId, documentId || undefined)
  const prompts = [
    ...(brief.data?.openQuestions ?? []).slice(0, 2),
    'What is in scope?',
    'What is out of scope?',
  ]
  const ask = useAsk(projectId, documentId || undefined)
  const create = useStoryFromAnswer(projectId)
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)

  return (
    <section className="scope-layout">
      <header className="page-intro">
        <h1>Technical Q&A</h1>
        <p>Answers use only the requirement documents indexed for this client. Each claim cites a passage. If the documents conflict or stay silent, the status says so.</p>
      </header>
      {error ? <p className="banner bad">{error}</p> : null}
      <div className="scope-columns single">
        <ScopeChat
          messages={messages.data ?? []}
          pending={ask.isPending}
          creatingId={create.isPending ? (create.variables ?? null) : null}
          prompts={prompts}
          onAsk={(question) => {
            setError(null)
            ask.mutate(question, {
              onError: (reason) => setError(reason instanceof ApiError ? reason.message : 'The question could not be answered.'),
            })
          }}
          onCreateStory={(messageId) => {
            setError(null)
            create.mutate(messageId, {
              onSuccess: () => navigate('../tickets'),
              onError: (reason) => setError(reason instanceof ApiError ? reason.message : 'The work ticket was not created.'),
            })
          }}
        />
      </div>
    </section>
  )
}
