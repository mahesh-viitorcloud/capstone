import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { ApiError } from '../api/client'
import { PlanChat } from '../components/PlanChat'
import { UploadDropzone } from '../components/UploadDropzone'
import { useActiveClient } from '../context/ActiveClientContext'
import { useDeleteDocument, useDocuments, useUpload } from '../hooks/useWorkspace'

export function DocsPage() {
  const { projectId } = useActiveClient()
  const documents = useDocuments(projectId)
  const upload = useUpload(projectId)
  const remove = useDeleteDocument(projectId)
  const [notice, setNotice] = useState<string | null>(null)
  const [rows, setRows] = useState<{ name: string; state: string }[]>([])

  async function take(files: File[]) {
    setNotice(null)
    for (const file of files) {
      setRows((current) => [...current, { name: file.name, state: 'Uploading' }])
      try {
        setRows((current) => current.map((row) => (row.name === file.name ? { ...row, state: 'Parsing' } : row)))
        const text = await file.text()
        const saved = await upload.mutateAsync({ filename: file.name, text })
        const state = saved.status === 'ready' ? 'Stored in the vector database' : 'Error'
        setRows((current) => current.map((row) => (row.name === file.name ? { ...row, state } : row)))
      } catch (error) {
        const message = error instanceof ApiError ? error.message : 'Upload failed.'
        setRows((current) => current.map((row) => (row.name === file.name ? { ...row, state: 'Error' } : row)))
        setNotice(message)
      }
    }
  }

  return (
    <section>
      <header className="page-intro">
        <h1>Client requirement</h1>
        <p>Drop a requirement file or paste notes and that text is stored in the vector database. Ask in the chat and the AI answers from what is stored. Removing a file keeps it here and takes it out of the vector database. Upload the same file, or a related one, and those stored vectors are updated.</p>
      </header>
      <PlanChat projectId={projectId} />
      <UploadDropzone
        busy={upload.isPending}
        onFiles={(files) => void take(files)}
        onPaste={(name, text) => void take([new File([text], name, { type: 'text/plain' })])}
      />
      {notice ? <p className="banner bad">{notice}</p> : null}
      {rows.length > 0 ? (
        <ul className="progress-list">
          {rows.map((row) => (
            <li key={`${row.name}-${row.state}`}>
              <span>{row.name}</span>
              <span>{row.state}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <ul className="doc-list">
        {[...(documents.data ?? [])]
          .sort((a, b) => Number(a.status === 'deleted') - Number(b.status === 'deleted'))
          .map((doc) => (
          <li key={doc.id}>
            <div>
              <strong>{doc.name}</strong>
              <span className="doc-type">{doc.docType === 'meeting_notes' ? 'Meeting notes' : doc.docType}</span>
              <p className="muted">{doc.status === 'deleted' ? 'Removed from the vector database. Upload this file again to store the latest text.' : doc.summarySnippet}</p>
            </div>
            <span className={`doc-status ${doc.status}`}>{doc.status === 'ready' ? 'Stored' : doc.status === 'deleted' ? 'Removed' : doc.status}</span>
            {doc.status === 'deleted' ? null : (
              <button type="button" className="icon-button" aria-label={`Delete ${doc.name}`} onClick={() => remove.mutate(doc.id)}>
                <Trash2 size={16} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
