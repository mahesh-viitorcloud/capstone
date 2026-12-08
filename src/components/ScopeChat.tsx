import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { FileText, Quote, Sparkles } from 'lucide-react'
import type { Citation, ScopeMessage, ScopeStatus } from '../types'

const PROMPTS = ['What is in scope?', 'What is out of scope?']

const STATUS_LABEL: Record<ScopeStatus, string> = {
  in_scope: 'In scope',
  out_of_scope: 'Out of scope',
  ambiguous: 'Ambiguous / conflict',
  not_found: 'Not found in docs',
}

export function ScopeChat({
  messages,
  pending,
  creatingId,
  prompts = PROMPTS,
  onAsk,
  onCreateStory,
}: {
  messages: ScopeMessage[]
  pending: boolean
  creatingId: string | null
  prompts?: string[]
  onAsk: (question: string) => void
  onCreateStory: (messageId: string) => void
}) {
  const [question, setQuestion] = useState(prompts[0] ?? 'What is in scope?')
  const [activeId, setActiveId] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' })
  }, [messages.length, pending])

  function submit(event: FormEvent) {
    event.preventDefault()
    const next = question.trim()
    if (!next || pending) return
    onAsk(next)
  }

  return (
    <section className="chat-panel">
      <form className="composer" onSubmit={submit}>
        <label htmlFor="scope-question">Ask against the current requirement</label>
        <div className="composer-row">
          <input
            id="scope-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask about the current requirement"
          />
          <button className="btn primary" type="submit" disabled={pending || question.trim().length === 0}>
            {pending ? 'Searching…' : 'Ask scope'}
          </button>
        </div>
      </form>
      <div className="prompt-row">
        {prompts.map((prompt) => (
          <button key={prompt} type="button" className="chip" disabled={pending} onClick={() => onAsk(prompt)}>
            {prompt}
          </button>
        ))}
      </div>
      <div className="transcript">
        {messages.length === 0 ? <p className="muted">Ask a question about the current requirement. The answer stays inside this client’s documents.</p> : null}
        {messages.map((message) => {
          const citations = message.qa?.citations ?? message.sources ?? []
          const selected = citations.find((item) => item.chunkId === activeId) ?? citations[0]
          return (
            <article key={message.id} className={message.role === 'pm' ? 'bubble pm' : 'bubble ai'}>
              <p className="who">{message.role === 'pm' ? 'You' : 'Technical assistant'}</p>
              {message.qa ? <span className={`scope-badge ${message.qa.scopeStatus}`}>{STATUS_LABEL[message.qa.scopeStatus]}</span> : null}
              <p className="bubble-text">{message.qa?.answer ?? message.text}</p>
              {message.role === 'ai' && citations.length > 0 ? (
                <CitationList
                  citations={citations}
                  selectedId={selected?.chunkId ?? null}
                  onSelect={setActiveId}
                />
              ) : null}
              {message.role === 'ai' && selected && citations.length > 0 ? <Evidence citation={selected} /> : null}
              {message.qa && message.qa.openQuestions.length > 0 ? (
                <ul className="fine-list">
                  {message.qa.openQuestions.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : null}
              {message.role === 'ai' ? (
                <button
                  type="button"
                  className="btn quiet"
                  disabled={creatingId === message.id || (message.qa != null && message.qa.scopeStatus !== 'in_scope')}
                  onClick={() => onCreateStory(message.id)}
                >
                  <Sparkles size={14} />
                  {creatingId === message.id ? 'Creating…' : 'Create work ticket'}
                </button>
              ) : null}
            </article>
          )
        })}
        <div ref={endRef} />
      </div>
    </section>
  )
}

function CitationList({
  citations,
  selectedId,
  onSelect,
}: {
  citations: Citation[]
  selectedId: string | null
  onSelect: (chunkId: string) => void
}) {
  return (
    <div className="cite-block">
      <p className="cite-label">Citations</p>
      <div className="cite-row">
        {citations.map((citation) => (
          <button
            key={citation.chunkId}
            type="button"
            className={citation.chunkId === selectedId ? 'cite-chip on' : 'cite-chip'}
            onClick={() => onSelect(citation.chunkId)}
          >
            <FileText size={14} />
            <span>{citation.docName}</span>
            <span className="muted">{citation.sectionOrPage}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function Evidence({ citation }: { citation: Citation }) {
  const kind = citation.docType === 'meeting_notes' ? 'meeting notes' : citation.docType
  return (
    <blockquote className="evidence">
      <p>
        <Quote size={14} />
        {citation.docName} ({kind}) — {citation.sectionOrPage}
      </p>
      <q>{citation.excerpt}</q>
    </blockquote>
  )
}
