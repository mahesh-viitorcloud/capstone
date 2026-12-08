import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../api/client'
import { useChat } from '../hooks/useWorkspace'

type Turn = {
  id: string
  role: 'user' | 'assistant'
  text: string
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
      setTurns((current) => [...current, { id: `assistant-${Date.now()}`, role: 'assistant', text: reply.text }])
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'I could not answer that.'
      setTurns((current) => [...current, { id: `assistant-error-${Date.now()}`, role: 'assistant', text: message }])
    }
  }

  return (
    <section className="plan-chat">
      <div className="transcript">
        {turns.length === 0 ? (
          <p className="muted">Ask about the requirement, or describe the work. I answer from what is already here, and I plan when you describe new work.</p>
        ) : null}
        {turns.map((turn) => (
          <article key={turn.id} className={turn.role === 'user' ? 'bubble pm' : 'bubble ai'}>
            <p className="who">{turn.role === 'user' ? 'You' : 'Assistant'}</p>
            <p className="bubble-text">{turn.text}</p>
          </article>
        ))}
        {chat.isPending ? <p className="muted">Thinking…</p> : null}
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
