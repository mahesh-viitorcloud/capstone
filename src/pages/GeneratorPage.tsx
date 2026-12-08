import { useEffect, useState } from 'react'
import { useActiveClient } from '../context/ActiveClientContext'
import { useDraft } from '../context/DraftContext'
import { useDocuments, useGenerate } from '../hooks/useWorkspace'

export function GeneratorPage() {
  const { projectId, client } = useActiveClient()
  const { documentId } = useDraft()
  const documents = useDocuments(projectId)
  const generate = useGenerate(projectId)
  const ready = (documents.data ?? []).filter((doc) => doc.status === 'ready')
  const readyKey = ready.map((doc) => doc.id).join('|')
  const [selected, setSelected] = useState<string[]>([])
  const [granularity, setGranularity] = useState<'flat' | 'epics'>('flat')
  const [notice, setNotice] = useState<string | null>(null)
  const [topic, setTopic] = useState('')
  const [jsonPreview, setJsonPreview] = useState('')

  useEffect(() => {
    const ids = readyKey ? readyKey.split('|') : []
    if (documentId && ids.includes(documentId)) setSelected([documentId])
    else setSelected(ids)
  }, [readyKey, documentId])

  function toggle(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  }

  return (
    <section>
      <header className="page-intro">
        <h1>Estimation</h1>
        <p>
          Stories are returned as structured JSON and checked on the API before they are added as drafts. Estimates use this client's{' '}
          {client?.estimationScale ?? 'hours'} scale. One point is 6 hours on the timeline. Tickets are drafted from the selected requirement. A focus the documents do not confirm is not turned into a ticket.
        </p>
      </header>
      <label className="inline">
        Requirement focus
        <input value={topic} placeholder="All requirements, or a focus such as attendance" onChange={(event) => setTopic(event.target.value)} />
      </label>
      <fieldset className="generator">
        <legend>Documents</legend>
        {ready.map((doc) => (
          <label key={doc.id}>
            <input type="checkbox" checked={selected.includes(doc.id)} onChange={() => toggle(doc.id)} />
            {doc.name}
          </label>
        ))}
        {ready.length === 0 ? <p className="muted">Index a requirements document first.</p> : null}
      </fieldset>
      <label className="inline">
        Granularity
        <select value={granularity} onChange={(event) => setGranularity(event.target.value as 'flat' | 'epics')}>
          <option value="flat">Flat stories</option>
          <option value="epics">Epics and stories</option>
        </select>
      </label>
      <button
        type="button"
        className="btn primary"
        disabled={generate.isPending || selected.length === 0}
        onClick={() =>
          generate.mutate(
            { docIds: selected, granularity, promptOrTopic: topic },
            {
              onSuccess: (result) => {
                setJsonPreview(JSON.stringify({ stories: result.stories }, null, 2))
                setNotice(
                  result.note ??
                    (result.added === 0
                      ? 'No new tickets. Existing estimates were left in place.'
                      : `${result.added} work ${result.added === 1 ? 'ticket' : 'tickets'} added to the draft board.`),
                )
              },
            },
          )
        }
      >
        {generate.isPending ? 'Estimating…' : 'Estimate work tickets'}
      </button>
      {notice ? <p className="banner">{notice}</p> : null}
      {jsonPreview ? (
        <div className="json-block">
          <p className="cite-label">Structured JSON</p>
          <pre>{jsonPreview}</pre>
        </div>
      ) : null}
    </section>
  )
}
