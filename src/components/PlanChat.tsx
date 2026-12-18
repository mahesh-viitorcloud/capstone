import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../api/client'
import { useChat } from '../hooks/useWorkspace'
import type { Citation } from '../types'

type Turn = {
  id: string
  role: 'user' | 'assistant'
  text: string
  citations?: Citation[]
}

export function PlanChat({ projectId }: { projectId: string }) {
  const chat = useChat(projectId)
  const [prompt, setPrompt] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' })
  }, [turns.length, chat.isPending])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const text = prompt.trim()
    if (text.length === 0 || chat.isPending) return
    setTurns((current) => [...current, { id: `user-${Date.now()}`, role: 'user', text }])
    setPrompt('')
    try {
      const reply = await chat.mutateAsync(text)
      setTurns((current) => [
        ...current,
        { id: `assistant-${Date.now()}`, role: 'assistant', text: reply.text, citations: reply.citations },
      ])
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'I could not answer that.'
      setTurns((current) => [...current, { id: `assistant-error-${Date.now()}`, role: 'assistant', text: message }])
    }
  }

  return (
    <section className="plan-chat">
      <div className="transcript">
        {turns.length === 0 ? (
          <p className="muted">Ask about an uploaded PDF or text file. The assistant answers from those documents and shows the source. Describe new work and it is stored, then planned.</p>
        ) : null}
        {turns.map((turn) => (
          <article key={turn.id} className={turn.role === 'user' ? 'bubble pm' : 'bubble ai'}>
            <p className="who">{turn.role === 'user' ? 'You' : 'AI'}</p>
            <p className="bubble-text">{turn.text}</p>
            {turn.citations && turn.citations.length > 0 ? (
              <ul className="citations">
                {turn.citations.map((citation) => (
                  <li key={citation.chunkId}>
                    <span>
                      {citation.docName} · {citation.sectionOrPage}
                    </span>
                    {citation.excerpt}
                  </li>
                ))}
              </ul>
            ) : null}
          </article>
        ))}
        {chat.isPending ? <p className="muted">Reading the stored PDF and text notes…</p> : null}
        <div ref={endRef} />
      </div>
      <form className="composer" onSubmit={(event) => void submit(event)}>
        <label htmlFor="plan-prompt">Chat</label>
        <div className="composer-row">
          <textarea
            id="plan-prompt"
            rows={3}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder="Ask a question, or describe the work to plan."
          />
          <button className="btn primary" type="submit" disabled={chat.isPending || prompt.trim().length === 0}>
            {chat.isPending ? 'Sending…' : 'Send'}
          </button>
        </div>
      </form>
    </section>
  )
}
