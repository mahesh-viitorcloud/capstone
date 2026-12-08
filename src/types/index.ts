export type IssueType = 'Story' | 'Task' | 'Bug'
export type PriorityLevel = 'High' | 'Medium' | 'Low'
export type StoryWorkflowStatus = 'draft' | 'approved' | 'pushed'
export type DocStatus = 'processing' | 'ready' | 'error' | 'deleted'
export type DocType = 'sow' | 'spec' | 'meeting_notes'
export type ScopeStatus = 'in_scope' | 'out_of_scope' | 'ambiguous' | 'not_found'
export type EstimationScale = 'points' | 'hours'

export interface ClientSummary {
  id: string
  name: string
  slug: string
  estimationScale: EstimationScale
}

export interface BoardView {
  provider: 'jira'
  projectKey: string
  issueType: 'Story'
  siteLabel: string
}

export interface ProjectSummary {
  id: string
  clientId: string
  name: string
  status: 'active' | 'paused'
  key: string
  board: BoardView
}

export interface RequirementDoc {
  id: string
  clientId: string
  projectId: string
  name: string
  docType: DocType
  uploadedAt: string
  status: DocStatus
  summarySnippet: string
  error?: string
}

export interface Citation {
  chunkId: string
  docName: string
  docType: DocType
  sectionOrPage: string
  excerpt: string
}

export interface ScopeQaResponse {
  question: string
  scopeStatus: ScopeStatus
  answer: string
  openQuestions: string[]
  citations: Citation[]
}

export interface GeneratedUserStory {
  tempId: string
  issueType: 'Story' | 'Task'
  priority: PriorityLevel
  title: string
  asA: string
  iWant: string
  soThat: string
  acceptanceCriteria: string[]
  storyPoints: 1 | 2 | 3 | 5 | 8 | 13
  estimateRationale: string
  sourceDocNames: string[]
}

export interface ScopeMessage {
  id: string
  projectId: string
  clientId: string
  role: 'pm' | 'ai'
  text: string
  qa?: ScopeQaResponse
  sources?: Citation[]
  documentId?: string
  createdAt: string
}

export interface ScopeBrief {
  summary: string
  inScope: string[]
  outOfScope: string[]
  assumptions: string[]
  openQuestions: string[]
  truncated: boolean
}

export interface DraftStory {
  id: string
  clientId: string
  projectId: string
  issueKey: string
  issueType: IssueType
  priority: PriorityLevel
  title: string
  userStory: string
  acceptanceCriteria: string[]
  storyPoints: number
  status: StoryWorkflowStatus
  rationale: string
  assumptions: string[]
  pushedAt?: string
  externalTicketId?: string
}

export interface PushResult {
  created: { storyId: string; issueKey: string }[]
  failed: { storyId: string; title: string; reason: string }[]
}

export interface SessionInfo {
  pmName: string
  clientIds: string[]
}

export interface TimelineItem {
  issueKey: string
  title: string
  hours: number
  start: string
  end: string
  status: StoryWorkflowStatus
}

export interface MilestoneItem {
  name: string
  date: string
  status: 'done' | 'current' | 'upcoming'
  detail: string
}

export interface DeliveryItem {
  name: string
  status: 'ready' | 'planned'
  detail: string
}

export interface DemoPlan {
  date: string
  audience: string
  agenda: string[]
  notes: string
}

export interface ProjectPlan {
  timeline: TimelineItem[]
  totalHours: number
  milestones: MilestoneItem[]
  delivery: DeliveryItem[]
  demo: DemoPlan
}

export const POINT_SCALE = [1, 2, 3, 5, 8, 13] as const
