import { useState } from 'react'
import type { DragEvent, FormEvent } from 'react'
import { Upload } from 'lucide-react'

export function UploadDropzone({
  busy,
  onFiles,
  onPaste,
}: {
  busy: boolean
  onFiles: (files: File[]) => void
  onPaste: (name: string, text: string) => void
}) {
  const [hot, setHot] = useState(false)
  const [name, setName] = useState('')
  const [text, setText] = useState('')

  function drop(event: DragEvent) {
    event.preventDefault()
    setHot(false)
    onFiles(Array.from(event.dataTransfer.files))
  }

  function paste(event: FormEvent) {
    event.preventDefault()
    onPaste(name.trim() || 'Pasted requirements', text)
    setName('')
    setText('')
  }

  return (
    <div className="upload-grid">
      <form
        className={hot ? 'dropzone hot' : 'dropzone'}
        onDragOver={(event) => {
          event.preventDefault()
          setHot(true)
        }}
        onDragLeave={() => setHot(false)}
        onDrop={drop}
      >
        <Upload size={18} />
        <strong>{busy ? 'Storing…' : 'Drop requirement files'}</strong>
        <p>PDF, Word, Markdown, or text. Text files are stored in the vector database. PDF and Word need a paste until a parser is connected.</p>
        <label className="btn primary">
          Browse
          <input
            type="file"
            accept=".pdf,.docx,.md,.txt,text/plain"
            multiple
            disabled={busy}
            onChange={(event) => {
              onFiles(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
        </label>
      </form>
      <form className="paste-form" onSubmit={paste}>
        <h2>Paste notes</h2>
        <label>
          Name
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Email from the client" />
        </label>
        <label>
          Requirements
          <textarea
            rows={8}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={'Overview\nWhat the client asked for.\n\nIn scope\n- The user can …'}
          />
        </label>
        <button className="btn" type="submit" disabled={busy || text.trim().length === 0}>
          Store notes
        </button>
      </form>
    </div>
  )
}
