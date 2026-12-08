import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useDocuments } from '../hooks/useWorkspace'
import type { RequirementDoc } from '../types'
import { useActiveClient } from './ActiveClientContext'

type DraftValue = {
  documentId: string
  document: RequirementDoc | null
  documents: RequirementDoc[]
  setDocumentId: (id: string) => void
}

const DraftContext = createContext<DraftValue | null>(null)

export function DraftProvider({ children }: { children: ReactNode }) {
  const { projectId } = useActiveClient()
  const documents = useDocuments(projectId)
  const ready = useMemo(() => (documents.data ?? []).filter((doc) => doc.status === 'ready'), [documents.data])
  const readyKey = ready.map((doc) => `${doc.id}:${doc.uploadedAt}`).join('|')
  const [documentId, setDocumentIdState] = useState('')

  useEffect(() => {
    if (!projectId || ready.length === 0) {
      setDocumentIdState('')
      return
    }
    const newest = [...ready].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))[0]
    const signature = `${newest.id}:${newest.uploadedAt}`
    const seen = localStorage.getItem(`draft-newest:${projectId}`)
    if (seen !== signature) {
      localStorage.setItem(`draft-newest:${projectId}`, signature)
      localStorage.setItem(`draft:${projectId}`, newest.id)
      setDocumentIdState(newest.id)
      return
    }
    const stored = localStorage.getItem(`draft:${projectId}`)
    const storedDoc = ready.find((doc) => doc.id === stored)
    setDocumentIdState((storedDoc ?? newest).id)
  }, [projectId, readyKey, ready])

  function setDocumentId(id: string) {
    setDocumentIdState(id)
    localStorage.setItem(`draft:${projectId}`, id)
  }

  return (
    <DraftContext.Provider
      value={{
        documentId,
        document: ready.find((doc) => doc.id === documentId) ?? null,
        documents: ready,
        setDocumentId,
      }}
    >
      {children}
    </DraftContext.Provider>
  )
}

export function useDraft() {
  const value = useContext(DraftContext)
  if (!value) throw new Error('useDraft must be used inside DraftProvider')
  return value
}
