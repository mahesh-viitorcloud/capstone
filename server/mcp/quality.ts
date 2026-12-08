import type { ScopeBrief } from '../engine.ts'
import type { DraftStory, ScopeQaResponse, ScopeStatus } from '../../src/types/index.ts'

export interface StoryQualityEval {
  evalId: string
  clientId: string
  projectId: string
  storyId: string
  storyKey: string
  pmReferenceTitle: string
  rubricScore: number
  acCompletenessScore: number
  pmEditRatio: number
  notes: string
}

export interface EstimateVarianceRecord {
  recordId: string
  clientId: string
  projectId: string
  storyId: string
  storyKey: string
  title: string
  aiPoints: number
  pmPoints: number
  deltaPoints: number
  absErrorPoints: number
}

export interface ScopeAnswerEval {
  evalId: string
  clientId: string
  projectId: string
  question: string
  predictedLabel: ScopeStatus
  expectedLabel: ScopeStatus
  isAccurate: boolean
  citationCount: number
  groundedInClientDocs: boolean
}

export interface QualitySummaryReport {
  clientId: string
  projectId: string
  avgStoryQualityScore: number
  avgEstimateDeltaPoints: number
  maeStoryPoints: number
  inScopeAccuracyPct: number
  totalEvaluatedStories: number
  totalEvaluatedQuestions: number
  stories: StoryQualityEval[]
  estimates: EstimateVarianceRecord[]
  answers: ScopeAnswerEval[]
}

const REFERENCES: Array<{
  match: RegExp
  title: string
  description: string
  acceptanceCriteria: string[]
  pmPoints: number
}> = [
  {
    match: /sign in with a company email/i,
    title: 'Sign in with company email and password',
    description: 'As a employee, I want to sign in with a company email and password, so that only the right person can open the record.',
    acceptanceCriteria: [
      'Employees can sign in with a company email and password.',
      'Invalid credentials are rejected and no session is created.',
    ],
    pmPoints: 5,
  },
  {
    match: /raise an it request/i,
    title: 'Raise an IT request with a category and one attachment',
    description: 'As a employee, I want to raise an IT request with a category, a description, and one attachment, so that the request can be tracked through to delivery.',
    acceptanceCriteria: ['The request stores a category, a description, and one attachment.', 'A missing attachment shows a clear message.'],
    pmPoints: 5,
  },
  {
    match: /assign a request/i,
    title: 'Assign a request and set its priority',
    description: 'As a service desk agent, I want to assign a request to an engineer and set a priority, so that the request can be tracked through to delivery.',
    acceptanceCriteria: ['The service desk can assign one engineer.', 'Priority is High, Medium, or Low.'],
    pmPoints: 2,
  },
]

const QUESTIONS: Array<{ question: string; expected: ScopeStatus }> = [
  { question: 'Is SSO in scope?', expected: 'ambiguous' },
  { question: 'Is a native mobile app in scope?', expected: 'out_of_scope' },
  { question: 'Can employees sign in with email and password?', expected: 'in_scope' },
  { question: 'Is satellite telemetry in scope?', expected: 'not_found' },
]

function questionsFor(brief?: ScopeBrief): Array<{ question: string; expected: ScopeStatus }> {
  if (!brief || (brief.inScope.length === 0 && brief.outOfScope.length === 0 && brief.openQuestions.length === 0)) return QUESTIONS
  const list: Array<{ question: string; expected: ScopeStatus }> = []
  if (brief.inScope.length > 0) list.push({ question: 'What is in scope?', expected: 'in_scope' })
  if (brief.outOfScope.length > 0) list.push({ question: 'What is out of scope?', expected: 'out_of_scope' })
  if (brief.openQuestions[0]) list.push({ question: brief.openQuestions[0], expected: 'ambiguous' })
  list.push({ question: 'Is satellite telemetry in scope?', expected: 'not_found' })
  return list
}

export function buildQualityReport(
  clientId: string,
  projectId: string,
  stories: DraftStory[],
  answer: (question: string) => ScopeQaResponse,
  brief?: ScopeBrief,
): QualitySummaryReport {
  const storyEvals: StoryQualityEval[] = []
  const estimates: EstimateVarianceRecord[] = []
  for (const story of stories) {
    const reference = REFERENCES.find((item) => item.match.test(story.title))
    if (!reference) continue
    storyEvals.push(
      evaluateStoryAgainstPm({
        evalId: `sq-${story.id}`,
        clientId,
        projectId,
        storyId: story.id,
        storyKey: story.issueKey,
        aiTitle: story.title,
        aiDescription: story.userStory,
        aiAcceptanceCriteria: story.acceptanceCriteria,
        pmReferenceStory: reference,
        finalApprovedDescription: story.status === 'draft' ? undefined : story.userStory,
      }),
    )
    const delta = story.storyPoints - reference.pmPoints
    estimates.push({
      recordId: `ev-${story.id}`,
      clientId,
      projectId,
      storyId: story.id,
      storyKey: story.issueKey,
      title: story.title,
      aiPoints: story.storyPoints,
      pmPoints: reference.pmPoints,
      deltaPoints: delta,
      absErrorPoints: Math.abs(delta),
    })
  }
  const answers = questionsFor(brief).map((item, index) => {
    const predicted = answer(item.question)
    const grounded = predicted.citations.every((citation) => citation.chunkId.startsWith('chk_'))
    return {
      evalId: `qa-${index + 1}`,
      clientId,
      projectId,
      question: item.question,
      predictedLabel: predicted.scopeStatus,
      expectedLabel: item.expected,
      isAccurate: predicted.scopeStatus === item.expected && (predicted.scopeStatus === 'not_found' || grounded),
      citationCount: predicted.citations.length,
      groundedInClientDocs: predicted.scopeStatus === 'not_found' ? predicted.citations.length === 0 : grounded && predicted.citations.length > 0,
    }
  })
  return {
    clientId,
    projectId,
    avgStoryQualityScore: average(storyEvals.map((item) => item.rubricScore)),
    avgEstimateDeltaPoints: round(mean(estimates.map((item) => item.deltaPoints))),
    maeStoryPoints: round(mean(estimates.map((item) => item.absErrorPoints))),
    inScopeAccuracyPct: answers.length === 0 ? 0 : Math.round((answers.filter((item) => item.isAccurate).length / answers.length) * 100),
    totalEvaluatedStories: storyEvals.length,
    totalEvaluatedQuestions: answers.length,
    stories: storyEvals,
    estimates,
    answers,
  }
}

function evaluateStoryAgainstPm(params: {
  evalId: string
  clientId: string
  projectId: string
  storyId: string
  storyKey: string
  aiTitle: string
  aiDescription: string
  aiAcceptanceCriteria: string[]
  pmReferenceStory: { title: string; description: string; acceptanceCriteria: string[] }
  finalApprovedDescription?: string
}): StoryQualityEval {
  const hasRole = /as a .+, i want .+, so that .+/i.test(params.aiDescription)
  const acScore = Math.min(100, params.aiAcceptanceCriteria.length * 33.4)
  const titleSim = tokenOverlapRatio(params.aiTitle, params.pmReferenceStory.title)
  const descSim = tokenOverlapRatio(params.aiDescription, params.pmReferenceStory.description)
  const acAlign = tokenOverlapRatio(params.aiAcceptanceCriteria.join(' '), params.pmReferenceStory.acceptanceCriteria.join(' '))
  const rubricScore = Math.round((hasRole ? 20 : 5) + acScore * 0.25 + titleSim * 20 + descSim * 20 + acAlign * 15)
  const pmEditRatio = params.finalApprovedDescription
    ? Number((1 - tokenOverlapRatio(params.aiDescription, params.finalApprovedDescription)).toFixed(2))
    : 0
  return {
    evalId: params.evalId,
    clientId: params.clientId,
    projectId: params.projectId,
    storyId: params.storyId,
    storyKey: params.storyKey,
    pmReferenceTitle: params.pmReferenceStory.title,
    rubricScore: Math.min(100, Math.max(0, rubricScore)),
    acCompletenessScore: Math.round(acScore),
    pmEditRatio,
    notes: hasRole
      ? 'Follows the As a / I want / so that structure and was compared with the PM reference.'
      : 'Missing an explicit As a / I want / so that structure.',
  }
}

function tokenOverlapRatio(a: string, b: string): number {
  const setA = tokens(a)
  const setB = tokens(b)
  if (setA.size === 0 || setB.size === 0) return 0
  let shared = 0
  for (const token of setA) if (setB.has(token)) shared += 1
  return shared / Math.max(setA.size, setB.size)
}

function tokens(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .split(/\W+/)
      .filter((word) => word.length > 2),
  )
}

function mean(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function average(values: number[]): number {
  return Math.round(mean(values))
}

function round(value: number): number {
  return Number(value.toFixed(2))
}
