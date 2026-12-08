import { useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { useClients, useProjects } from '../hooks/useWorkspace'
import type { ClientSummary, ProjectSummary } from '../types'

type ActiveClientValue = {
  clientId: string
  projectId: string
  client: ClientSummary | null
  project: ProjectSummary | null
  clients: ClientSummary[]
  projects: ProjectSummary[]
  loading: boolean
}

const ActiveClientContext = createContext<ActiveClientValue | null>(null)

export function ActiveClientProvider({ children }: { children: ReactNode }) {
  const { clientId = '', projectId = '' } = useParams()
  const queryClient = useQueryClient()
  const previous = useRef(clientId)
  const clientsQuery = useClients()
  const projectsQuery = useProjects(clientId)

  useEffect(() => {
    if (previous.current && previous.current !== clientId) {
      void queryClient.invalidateQueries()
    }
    previous.current = clientId
  }, [clientId, queryClient])

  const value: ActiveClientValue = {
    clientId,
    projectId,
    client: clientsQuery.data?.find((item) => item.id === clientId) ?? null,
    project: projectsQuery.data?.find((item) => item.id === projectId) ?? null,
    clients: clientsQuery.data ?? [],
    projects: projectsQuery.data ?? [],
    loading: clientsQuery.isLoading || projectsQuery.isLoading,
  }

  return <ActiveClientContext.Provider value={value}>{children}</ActiveClientContext.Provider>
}

export function useActiveClient() {
  const value = useContext(ActiveClientContext)
  if (!value) throw new Error('useActiveClient must be used inside ActiveClientProvider')
  return value
}
