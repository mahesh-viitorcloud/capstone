import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  askQuestion,
  bulk,
  createStoryFromAnswer,
  fetchBrief,
  fetchClients,
  fetchDocuments,
  fetchMessages,
  draftFromDiff,
  fetchDiff,
  fetchPlan,
  fetchProjects,
  fetchQuality,
  fetchSession,
  fetchSprint,
  fetchStories,
  generate,
  keys,
  sendChat,
  patchStory,
  pushToBoard,
  regenerate,
  removeDocument,
  uploadDocument,
} from '../api/workspace'
import type { DraftStory } from '../types'

export function useSession() {
  return useQuery({ queryKey: keys.session, queryFn: fetchSession })
}

export function useClients() {
  return useQuery({ queryKey: keys.clients, queryFn: fetchClients })
}

export function useProjects(clientId: string) {
  return useQuery({
    queryKey: keys.projects(clientId),
    queryFn: () => fetchProjects(clientId),
    enabled: Boolean(clientId),
  })
}

export function useDocuments(projectId: string) {
  return useQuery({
    queryKey: keys.documents(projectId),
    queryFn: () => fetchDocuments(projectId),
    enabled: Boolean(projectId),
  })
}

export function useBrief(projectId: string, documentId?: string) {
  return useQuery({
    queryKey: [...keys.brief(projectId), documentId ?? 'all'],
    queryFn: () => fetchBrief(projectId, documentId),
    enabled: Boolean(projectId && documentId),
  })
}

export function useMessages(projectId: string, documentId?: string) {
  return useQuery({
    queryKey: [...keys.messages(projectId), documentId ?? 'all'],
    queryFn: () => fetchMessages(projectId, documentId),
    enabled: Boolean(projectId && documentId),
  })
}

export function usePlan(projectId: string, documentId?: string) {
  return useQuery({
    queryKey: [...keys.plan(projectId), documentId ?? 'all'],
    queryFn: () => fetchPlan(projectId, documentId),
    enabled: Boolean(projectId && documentId),
  })
}

export function useStories(projectId: string, documentId?: string) {
  return useQuery({
    queryKey: [...keys.stories(projectId), documentId ?? 'all'],
    queryFn: () => fetchStories(projectId, documentId),
    enabled: Boolean(projectId && documentId),
  })
}

function refreshProject(queryClient: ReturnType<typeof useQueryClient>, projectId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.documents(projectId) }),
    queryClient.invalidateQueries({ queryKey: keys.brief(projectId) }),
    queryClient.invalidateQueries({ queryKey: keys.messages(projectId) }),
    queryClient.invalidateQueries({ queryKey: keys.stories(projectId) }),
    queryClient.invalidateQueries({ queryKey: keys.plan(projectId) }),
    queryClient.invalidateQueries({ queryKey: keys.sprint(projectId) }),
    queryClient.invalidateQueries({ queryKey: keys.quality(projectId) }),
    queryClient.invalidateQueries({ queryKey: keys.diff(projectId) }),
  ])
}

export function useUpload(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { filename: string; text: string }) => uploadDocument(projectId, input.filename, input.text),
    onSuccess: (document) => {
      if (document.status === 'ready') {
        localStorage.setItem(`draft:${projectId}`, document.id)
        localStorage.setItem(`draft-newest:${projectId}`, `${document.id}:${document.uploadedAt}`)
      }
      return refreshProject(queryClient, projectId)
    },
  })
}

export function useDeleteDocument(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (documentId: string) => removeDocument(projectId, documentId),
    onSuccess: () => refreshProject(queryClient, projectId),
  })
}

export function useChat(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (message: string) => sendChat(projectId, message),
    onSuccess: (result) => {
      if (result.planned) return refreshProject(queryClient, projectId)
    },
  })
}

export function useAsk(projectId: string, documentId?: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (question: string) => askQuestion(projectId, question, documentId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.messages(projectId) }),
  })
}

export function useStoryFromAnswer(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (messageId: string) => createStoryFromAnswer(projectId, messageId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.stories(projectId) })
      void queryClient.invalidateQueries({ queryKey: keys.plan(projectId) })
    },
  })
}

export function useGenerate(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { docIds: string[]; granularity: 'flat' | 'epics'; promptOrTopic?: string }) =>
      generate(projectId, input.docIds, input.granularity, input.promptOrTopic),
    onSuccess: () => refreshProject(queryClient, projectId),
  })
}

export function usePatchStory(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { storyId: string; patch: Partial<DraftStory> }) =>
      patchStory(projectId, input.storyId, input.patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.stories(projectId) })
      void queryClient.invalidateQueries({ queryKey: keys.plan(projectId) })
    },
  })
}

export function useRegenerate(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { storyId: string; note: string }) => regenerate(projectId, input.storyId, input.note),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.stories(projectId) })
      void queryClient.invalidateQueries({ queryKey: keys.plan(projectId) })
    },
  })
}

export function useBulk(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { action: 'approve' | 'delete'; storyIds: string[] }) =>
      bulk(projectId, input.action, input.storyIds),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.stories(projectId) })
      void queryClient.invalidateQueries({ queryKey: keys.plan(projectId) })
    },
  })
}

export function usePush(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (storyIds: string[]) => pushToBoard(projectId, storyIds),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.stories(projectId) })
      void queryClient.invalidateQueries({ queryKey: keys.plan(projectId) })
      void queryClient.invalidateQueries({ queryKey: keys.sprint(projectId) })
    },
  })
}

export function useSprint(projectId: string) {
  return useQuery({
    queryKey: keys.sprint(projectId),
    queryFn: () => fetchSprint(projectId),
    enabled: Boolean(projectId),
  })
}

export function useDiff(projectId: string, documentId?: string) {
  return useQuery({
    queryKey: [...keys.diff(projectId), documentId ?? 'all'],
    queryFn: () => fetchDiff(projectId, documentId),
    enabled: Boolean(projectId && documentId),
  })
}

export function useDraftFromDiff(projectId: string, documentId?: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => draftFromDiff(projectId, documentId),
    onSuccess: () => refreshProject(queryClient, projectId),
  })
}

export function useQuality(projectId: string, documentId?: string) {
  return useQuery({
    queryKey: [...keys.quality(projectId), documentId ?? 'all'],
    queryFn: () => fetchQuality(projectId, documentId),
    enabled: Boolean(projectId && documentId),
  })
}
