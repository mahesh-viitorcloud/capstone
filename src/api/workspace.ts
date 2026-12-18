import { z } from 'zod'
import type {
  ClientSummary,
  DraftStory,
  EstimationScale,
  IssueType,
  PriorityLevel,
  ProjectSummary,
  ProjectPlan,
  PushResult,
  RequirementDoc,
  GeneratedUserStory,
  ScopeBrief,
  ScopeMessage,
  SessionInfo,
  StoryWorkflowStatus,
} from '../types'
import { POINT_SCALE } from '../types'
import { api } from './client'

const scale = z.enum(['points', 'hours']) satisfies z.ZodType<EstimationScale>
const issueType = z.enum(['Story', 'Task', 'Bug']) satisfies z.ZodType<IssueType>
const priority = z.enum(['High', 'Medium', 'Low']) satisfies z.ZodType<PriorityLevel>
const status = z.enum(['draft', 'approved', 'pushed']) satisfies z.ZodType<StoryWorkflowStatus>

const clientSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  estimationScale: scale,
})

const projectSchema = z.object({
  id: z.string(),
  clientId: z.string(),
  name: z.string(),
  status: z.enum(['active', 'paused']),
  key: z.string(),
  board: z.object({
    provider: z.literal('jira'),
    projectKey: z.string(),
    issueType: z.literal('Story'),
    siteLabel: z.string(),
  }),
})

const docSchema = z.object({
  id: z.string(),
  clientId: z.string(),
  projectId: z.string(),
  name: z.string(),
  docType: z.enum(['sow', 'spec', 'meeting_notes']),
  uploadedAt: z.string(),
  status: z.enum(['processing', 'ready', 'error', 'deleted']),
  summarySnippet: z.string(),
  error: z.string().optional(),
})

const citationSchema = z.object({
  chunkId: z.string(),
  docName: z.string(),
  docType: z.enum(['sow', 'spec', 'meeting_notes']),
  sectionOrPage: z.string(),
  excerpt: z.string(),
})

const qaSchema = z.object({
  question: z.string(),
  scopeStatus: z.enum(['in_scope', 'out_of_scope', 'ambiguous', 'not_found']),
  answer: z.string(),
  openQuestions: z.array(z.string()),
  citations: z.array(citationSchema),
})

const messageSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  clientId: z.string(),
  role: z.enum(['pm', 'ai']),
  text: z.string(),
  qa: qaSchema.optional(),
  sources: z.array(citationSchema).optional(),
  documentId: z.string().optional(),
  createdAt: z.string(),
})

const briefSchema = z.object({
  summary: z.string(),
  inScope: z.array(z.string()),
  outOfScope: z.array(z.string()),
  assumptions: z.array(z.string()),
  openQuestions: z.array(z.string()),
  truncated: z.boolean(),
})

const storySchema = z.object({
  id: z.string(),
  clientId: z.string(),
  projectId: z.string(),
  issueKey: z.string(),
  issueType,
  priority,
  title: z.string(),
  userStory: z.string(),
  acceptanceCriteria: z.array(z.string()),
  storyPoints: z.number().refine((value) => (POINT_SCALE as readonly number[]).includes(value)),
  status,
  rationale: z.string(),
  assumptions: z.array(z.string()),
  pushedAt: z.string().optional(),
  externalTicketId: z.string().optional(),
})

const pushSchema = z.object({
  created: z.array(z.object({ storyId: z.string(), issueKey: z.string() })),
  failed: z.array(z.object({ storyId: z.string(), title: z.string(), reason: z.string() })),
})

export const keys = {
  session: ['session'] as const,
  clients: ['clients'] as const,
  projects: (clientId: string) => ['projects', clientId] as const,
  documents: (projectId: string) => ['documents', projectId] as const,
  brief: (projectId: string) => ['brief', projectId] as const,
  messages: (projectId: string) => ['messages', projectId] as const,
  stories: (projectId: string) => ['stories', projectId] as const,
  plan: (projectId: string) => ['plan', projectId] as const,
  sprint: (projectId: string) => ['sprint', projectId] as const,
  diff: (projectId: string) => ['diff', projectId] as const,
  quality: (projectId: string) => ['quality', projectId] as const,
}

export function fetchSession(): Promise<SessionInfo> {
  return api<SessionInfo>('/api/session').then((body) =>
    z.object({ pmName: z.string(), clientIds: z.array(z.string()) }).parse(body),
  )
}

export function fetchClients(): Promise<ClientSummary[]> {
  return api<ClientSummary[]>('/api/clients').then((body) => z.array(clientSchema).parse(body))
}

export function fetchProjects(clientId: string): Promise<ProjectSummary[]> {
  return api<ProjectSummary[]>(`/api/clients/${clientId}/projects`).then((body) => z.array(projectSchema).parse(body))
}

export function fetchDocuments(projectId: string): Promise<RequirementDoc[]> {
  return api<RequirementDoc[]>(`/api/projects/${projectId}/documents`).then((body) => z.array(docSchema).parse(body))
}

export function uploadDocument(
  projectId: string,
  input: { filename: string; text?: string; pdfBase64?: string },
): Promise<RequirementDoc> {
  return api<RequirementDoc>(`/api/projects/${projectId}/documents`, {
    method: 'POST',
    body: JSON.stringify(input),
  }).then((body) => docSchema.parse(body))
}

export function removeDocument(projectId: string, documentId: string): Promise<void> {
  return api(`/api/projects/${projectId}/documents/${documentId}`, { method: 'DELETE' })
}

function withDocument(path: string, documentId?: string): string {
  if (!documentId) return path
  return `${path}${path.includes('?') ? '&' : '?'}documentId=${encodeURIComponent(documentId)}`
}

export function fetchBrief(projectId: string, documentId?: string): Promise<ScopeBrief> {
  return api<ScopeBrief>(withDocument(`/api/projects/${projectId}/brief`, documentId)).then((body) => briefSchema.parse(body))
}

export function fetchMessages(projectId: string, documentId?: string): Promise<ScopeMessage[]> {
  return api<ScopeMessage[]>(withDocument(`/api/projects/${projectId}/messages`, documentId)).then((body) => z.array(messageSchema).parse(body))
}

export function sendChat(
  projectId: string,
  message: string,
): Promise<{ text: string; planned: boolean; documentId?: string; citations?: z.infer<typeof citationSchema>[] }> {
  return api<{ text: string; planned: boolean; documentId?: string; citations?: z.infer<typeof citationSchema>[] }>(
    `/api/projects/${projectId}/chat`,
    {
      method: 'POST',
      body: JSON.stringify({ message }),
    },
  ).then((body) =>
    z
      .object({
        text: z.string(),
        planned: z.boolean(),
        documentId: z.string().optional(),
        citations: z.array(citationSchema).optional(),
      })
      .parse(body),
  )
}

export function askQuestion(projectId: string, question: string, documentId?: string): Promise<ScopeMessage> {
  return api<ScopeMessage>(`/api/projects/${projectId}/ask`, {
    method: 'POST',
    body: JSON.stringify({ question, documentId }),
  }).then((body) => messageSchema.parse(body))
}

const generatedStorySchema = z.object({
  tempId: z.string(),
  issueType: z.enum(['Story', 'Task']),
  priority,
  title: z.string(),
  asA: z.string(),
  iWant: z.string(),
  soThat: z.string(),
  acceptanceCriteria: z.array(z.string()),
  storyPoints: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(5), z.literal(8), z.literal(13)]),
  estimateRationale: z.string(),
  sourceDocNames: z.array(z.string()),
})

export function generate(
  projectId: string,
  docIds: string[],
  granularity: 'flat' | 'epics',
  promptOrTopic?: string,
): Promise<{ added: number; stories: GeneratedUserStory[]; note?: string }> {
  return api<{ added: number; stories: GeneratedUserStory[]; note?: string }>(`/api/projects/${projectId}/stories/generate`, {
    method: 'POST',
    body: JSON.stringify({ docIds, granularity, promptOrTopic }),
  }).then((body) =>
    z
      .object({
        added: z.number(),
        stories: z.array(generatedStorySchema),
        note: z.string().optional(),
      })
      .parse(body),
  )
}

const planSchema = z.object({
  timeline: z.array(
    z.object({
      issueKey: z.string(),
      title: z.string(),
      hours: z.number(),
      start: z.string(),
      end: z.string(),
      status,
    }),
  ),
  totalHours: z.number(),
  milestones: z.array(
    z.object({
      name: z.string(),
      date: z.string(),
      status: z.enum(['done', 'current', 'upcoming']),
      detail: z.string(),
    }),
  ),
  delivery: z.array(
    z.object({
      name: z.string(),
      status: z.enum(['ready', 'planned']),
      detail: z.string(),
    }),
  ),
  demo: z.object({
    date: z.string(),
    audience: z.string(),
    agenda: z.array(z.string()),
    notes: z.string(),
  }),
})

export function fetchPlan(projectId: string, documentId?: string): Promise<ProjectPlan> {
  return api<ProjectPlan>(withDocument(`/api/projects/${projectId}/plan`, documentId)).then((body) => planSchema.parse(body))
}

export function fetchStories(projectId: string, documentId?: string): Promise<DraftStory[]> {
  return api<DraftStory[]>(withDocument(`/api/projects/${projectId}/stories`, documentId)).then((body) => z.array(storySchema).parse(body))
}

export function patchStory(projectId: string, storyId: string, patch: Partial<DraftStory>): Promise<DraftStory> {
  return api<DraftStory>(`/api/projects/${projectId}/stories/${storyId}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  }).then((body) => storySchema.parse(body))
}

export function createStoryFromAnswer(projectId: string, messageId: string): Promise<DraftStory> {
  return api<DraftStory>(`/api/projects/${projectId}/stories/from-answer`, {
    method: 'POST',
    body: JSON.stringify({ messageId }),
  }).then((body) => storySchema.parse(body))
}

export function regenerate(projectId: string, storyId: string, note: string): Promise<DraftStory> {
  return api<DraftStory>(`/api/projects/${projectId}/stories/${storyId}/regenerate`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  }).then((body) => storySchema.parse(body))
}

export function bulk(projectId: string, action: 'approve' | 'delete', storyIds: string[]): Promise<{ changed: number }> {
  return api<{ changed: number }>(`/api/projects/${projectId}/stories/bulk`, {
    method: 'POST',
    body: JSON.stringify({ action, storyIds }),
  }).then((body) => z.object({ changed: z.number() }).parse(body))
}

export function pushToBoard(projectId: string, storyIds: string[]): Promise<PushResult> {
  return api<PushResult>(`/api/projects/${projectId}/stories/push`, {
    method: 'POST',
    body: JSON.stringify({ storyIds }),
  }).then((body) => pushSchema.parse(body))
}

const sprintSchema = z.object({
  clientId: z.string(),
  projectKey: z.string(),
  sprintName: z.string(),
  state: z.enum(['ACTIVE', 'PLANNING']),
  totalTickets: z.number(),
  completedTickets: z.number(),
  committedPoints: z.number(),
  completedPoints: z.number(),
  tickets: z.array(
    z.object({
      key: z.string(),
      summary: z.string(),
      storyPoints: z.number(),
      status: z.enum(['To Do', 'In Progress', 'Done']),
      type: z.enum(['Story', 'Task']),
    }),
  ),
})

const changeSchema = z.object({
  sectionId: z.string(),
  heading: z.string(),
  changeKind: z.enum(['added', 'removed', 'modified']),
  summary: z.string(),
  beforeText: z.string().optional(),
  afterText: z.string().optional(),
  requiresChangeOrder: z.boolean(),
})

const diffSchema = z.object({
  clientId: z.string(),
  fromVersion: z.string(),
  toVersion: z.string(),
  changes: z.array(changeSchema),
})

const qualitySchema = z.object({
  clientId: z.string(),
  projectId: z.string(),
  avgStoryQualityScore: z.number(),
  avgEstimateDeltaPoints: z.number(),
  maeStoryPoints: z.number(),
  inScopeAccuracyPct: z.number(),
  totalEvaluatedStories: z.number(),
  totalEvaluatedQuestions: z.number(),
  stories: z.array(
    z.object({
      storyKey: z.string(),
      pmReferenceTitle: z.string(),
      rubricScore: z.number(),
      notes: z.string(),
    }),
  ),
  estimates: z.array(
    z.object({
      storyKey: z.string(),
      title: z.string(),
      aiPoints: z.number(),
      pmPoints: z.number(),
      deltaPoints: z.number(),
    }),
  ),
  answers: z.array(
    z.object({
      question: z.string(),
      predictedLabel: z.string(),
      expectedLabel: z.string(),
      isAccurate: z.boolean(),
      citationCount: z.number(),
    }),
  ),
})

export type SprintStatus = z.infer<typeof sprintSchema>
export type ScopeDiff = z.infer<typeof diffSchema>
export type QualityReport = z.infer<typeof qualitySchema>

export function fetchSprint(projectId: string): Promise<SprintStatus> {
  return api<SprintStatus>(`/api/projects/${projectId}/sprint`).then((body) => sprintSchema.parse(body))
}

export function fetchDiff(projectId: string, documentId?: string): Promise<ScopeDiff> {
  return api<ScopeDiff>(withDocument(`/api/projects/${projectId}/scope-diff`, documentId)).then((body) => diffSchema.parse(body))
}

export function draftFromDiff(projectId: string, documentId?: string): Promise<{ added: number }> {
  return api<{ added: number }>(`/api/projects/${projectId}/scope-diff/stories`, {
    method: 'POST',
    body: JSON.stringify({ documentId }),
  }).then((body) => z.object({ added: z.number() }).parse(body))
}

export function fetchQuality(projectId: string, documentId?: string): Promise<QualityReport> {
  return api<QualityReport>(withDocument(`/api/projects/${projectId}/quality`, documentId)).then((body) => qualitySchema.parse(body))
}

export function resetDemo(): Promise<void> {
  return api('/api/session/reset', { method: 'POST', body: JSON.stringify({}) })
}
