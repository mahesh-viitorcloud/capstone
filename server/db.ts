import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyzeDocuments, piecesForIndex, prepareDocumentText } from './engine'
import type { GeneratedStory, ScopeBrief } from './engine'
import { boardCredential } from './secrets'
import { groundQuestion, inferDocType, ragAnswer, retrieveChunks, toStructuredStory, validateStories } from './rag'
import { answerWithCursor } from './llm.ts'
import { askVectors, indexVectors } from './vector/client.ts'
import type { VectorChunk } from './vector/client.ts'
import type { RagChunk } from './rag'
import type { Citation, ScopeStatus } from '../src/types/index.ts'
import type {
  ClientSummary,
  DocType,
  DraftStory,
  EstimationScale,
  GeneratedUserStory,
  IssueType,
  PriorityLevel,
  ProjectSummary,
  PushResult,
  ProjectPlan,
  RequirementDoc,
  ScopeMessage,
} from '../src/types/index.ts'

const POINT_SCALE = [1, 2, 3, 5, 8, 13] as const

type ClientRecord = {
  id: string
  name: string
  slug: string
  estimationScale: EstimationScale
  siteLabel: string
}

type ProjectRecord = {
  id: string
  clientId: string
  name: string
  status: 'active' | 'paused'
  key: string
}

type DocRecord = {
  id: string
  clientId: string
  projectId: string
  name: string
  docType: DocType
  text: string
  uploadedAt: string
  status: RequirementDoc['status']
  summarySnippet: string
  error?: string
}

type ChunkRecord = RagChunk & { docId: string }

type StoryRecord = DraftStory & {
  fingerprint: string
  sourceExcerpt: string
}

type Database = {
  clients: ClientRecord[]
  projects: ProjectRecord[]
  documents: DocRecord[]
  chunks: ChunkRecord[]
  messages: ScopeMessage[]
  stories: StoryRecord[]
  sequences: Record<string, number>
}

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data')
const dataFile = path.join(dataDir, 'workspace.json')

let db: Database = {
  clients: [],
  projects: [],
  documents: [],
  chunks: [],
  messages: [],
  stories: [],
  sequences: {},
}

function stored(): Database | undefined {
  try {
    const parsed = JSON.parse(readFileSync(dataFile, 'utf8')) as Database
    if (!Array.isArray(parsed.clients) || !Array.isArray(parsed.projects)) return undefined
    const firstChunk = parsed.chunks[0] as { docType?: string } | undefined
    if (parsed.chunks.length > 0 && !firstChunk?.docType) return undefined
    return parsed
  } catch {
    return undefined
  }
}

function save(): void {
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(dataFile, JSON.stringify(db, null, 2))
}

function publicDoc(doc: DocRecord): RequirementDoc {
  return {
    id: doc.id,
    clientId: doc.clientId,
    projectId: doc.projectId,
    name: doc.name,
    docType: doc.docType,
    uploadedAt: doc.uploadedAt,
    status: doc.status,
    summarySnippet: doc.summarySnippet,
    error: doc.error,
  }
}

function publicStory(story: StoryRecord): DraftStory {
  const { fingerprint: _fingerprint, sourceExcerpt: _sourceExcerpt, ...rest } = story
  return rest
}

function boardFor(client: ClientRecord, project: ProjectRecord): ProjectSummary['board'] {
  return {
    provider: 'jira',
    projectKey: project.key,
    issueType: 'Story',
    siteLabel: client.siteLabel,
  }
}

export function listClients(allowedIds: string[]): ClientSummary[] {
  return db.clients
    .filter((client) => allowedIds.includes(client.id))
    .map(({ id, name, slug, estimationScale }) => ({ id, name, slug, estimationScale }))
}

export function listProjects(clientId: string): ProjectSummary[] {
  const client = db.clients.find((item) => item.id === clientId)
  if (!client) return []
  return db.projects
    .filter((project) => project.clientId === clientId)
    .map((project) => ({
      id: project.id,
      clientId: project.clientId,
      name: project.name,
      status: project.status,
      key: project.key,
      board: boardFor(client, project),
    }))
}

export function findProject(projectId: string): ProjectRecord | undefined {
  return db.projects.find((project) => project.id === projectId)
}

export function listDocuments(projectId: string): RequirementDoc[] {
  return db.documents.filter((doc) => doc.projectId === projectId).map(publicDoc)
}

export function projectBrief(projectId: string, documentId?: string): ScopeBrief {
  const docs = docsFor(projectId, documentId)
  return analyzeDocuments(docs.map((doc) => ({ name: doc.name, text: doc.text }))).brief
}

export function listMessages(projectId: string, documentId?: string): ScopeMessage[] {
  return db.messages.filter((message) => message.projectId === projectId && (!documentId || message.documentId === documentId))
}

export function listChunks(projectId: string): ChunkRecord[] {
  return db.chunks.filter((chunk) => chunk.projectId === projectId)
}

export function listStories(projectId: string, documentId?: string): DraftStory[] {
  const name = documentName(projectId, documentId)
  return db.stories
    .filter((story) => story.projectId === projectId && (!name || storySource(story) === name))
    .map(publicStory)
}

function docsFor(projectId: string, documentId?: string): DocRecord[] {
  return readyDocs(projectId).filter((doc) => !documentId || doc.id === documentId)
}

function documentName(projectId: string, documentId?: string): string | undefined {
  if (!documentId) return undefined
  return readyDocs(projectId).find((doc) => doc.id === documentId)?.name
}

export function addDocument(
  project: ProjectRecord,
  filename: string,
  text: string,
): { ok: true; document: RequirementDoc } | { ok: false; message: string } {
  const prepared = prepareDocumentText(text)
  if (!prepared.ok) {
    const failed: DocRecord = {
      id: `doc-${randomUUID()}`,
      clientId: project.clientId,
      projectId: project.id,
      name: filename.trim() || 'Upload',
      docType: inferDocType(filename),
      text: '',
      uploadedAt: new Date().toISOString(),
      status: 'error',
      summarySnippet: prepared.message,
      error: prepared.message,
    }
    db.documents.push(failed)
    save()
    return { ok: true, document: publicDoc(failed) }
  }
  const doc: DocRecord = {
    id: `doc-${randomUUID()}`,
    clientId: project.clientId,
    projectId: project.id,
    name: filename.trim() || 'Pasted requirements',
    docType: inferDocType(filename),
    text: prepared.text,
    uploadedAt: new Date().toISOString(),
    status: 'ready',
    summarySnippet: snippet(prepared.text),
  }
  const previous = relatedDocument(project.id, doc.name, doc.text)
  if (previous) {
    previous.name = doc.name
    previous.text = doc.text
    previous.docType = doc.docType
    previous.uploadedAt = doc.uploadedAt
    previous.summarySnippet = doc.summarySnippet
    previous.status = 'ready'
    delete previous.error
    reconcileProject(project, true)
    return { ok: true, document: publicDoc(previous) }
  }
  db.documents.push(doc)
  db.chunks.push(...chunkDocument(doc))
  reconcileProject(project, true)
  return { ok: true, document: publicDoc(doc) }
}

export function deleteDocument(projectId: string, documentId: string): boolean {
  const doc = db.documents.find((item) => item.id === documentId && item.projectId === projectId)
  if (!doc || doc.status === 'deleted') return false
  doc.status = 'deleted'
  db.chunks = db.chunks.filter((chunk) => chunk.docId !== documentId)
  const project = db.projects.find((item) => item.id === projectId)
  if (project) reconcileProject(project, true)
  else save()
  return true
}

function relatedDocument(projectId: string, name: string, text: string): DocRecord | undefined {
  const named = db.documents.find(
    (item) => item.projectId === projectId && item.status !== 'error' && item.name.toLowerCase() === name.toLowerCase(),
  )
  if (named) return named
  const key = nameKey(name)
  const byName = db.documents.filter(
    (item) => item.projectId === projectId && item.status === 'deleted' && nameKey(item.name) === key && key.length > 2,
  )
  if (byName.length === 1) return byName[0]
  let best: { doc: DocRecord; score: number } | undefined
  for (const item of db.documents) {
    if (item.projectId !== projectId || item.status !== 'deleted' || !item.text.trim()) continue
    const score = textOverlap(item.text, text)
    if (score >= 0.6 && (!best || score > best.score)) best = { doc: item, score }
  }
  return best?.doc
}

function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, '')
    .replace(/\s*(?:copy|\(\d+\)|\[\d+\]|v\d+|revised|final|updated?)$/g, '')
    .replace(/[^a-z0-9]+/g, '')
}

function textOverlap(left: string, right: string): number {
  const words = (value: string) => new Set(value.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2))
  const a = words(left)
  const b = words(right)
  if (a.size < 8 || b.size < 8) return 0
  let shared = 0
  for (const word of a) if (b.has(word)) shared += 1
  return shared / (a.size + b.size - shared)
}

export function ask(project: ProjectRecord, question: string, documentId?: string): ScopeMessage {
  const chunks = db.chunks.filter((chunk) => chunk.projectId === project.id && (!documentId || chunk.docId === documentId))
  const trimmed = question.trim()
  const listing = /^(what is in scope|what is included|whats included|what is out of scope|list out of scope|what is excluded|what is not included)\b/i.test(trimmed)
  const keyword = retrieveChunks(chunks, project.clientId, project.id, trimmed)
  let retrieved = keyword
  let spoken = ''
  if (!listing && !/\b(sso|saml|single sign-on|single sign on)\b/i.test(trimmed)) {
    const stored = askVectors(project.clientId, project.id, trimmed)
    const hits = closestHits(stored.hits.filter((hit) => !documentId || hit.docId === documentId)).map(asRagChunk)
    if (hits.length > 0) {
      retrieved = hits
      spoken = ragAnswer(trimmed, hits).answer
    }
  }
  const grounded = groundQuestion(trimmed, retrieved)
  const rag = spoken ? ragAnswer(trimmed, retrieved) : null
  const qa = rag
    ? {
        ...grounded,
        answer: spoken || rag.answer,
        citations: rag.citations.length > 0 ? rag.citations : grounded.citations,
        scopeStatus: grounded.scopeStatus === 'not_found' && retrieved.length > 0 ? scopeFromChunks(retrieved) : grounded.scopeStatus,
      }
    : grounded
  const now = new Date().toISOString()
  const user: ScopeMessage = {
    id: `msg-${randomUUID()}`,
    projectId: project.id,
    clientId: project.clientId,
    role: 'pm',
    text: question.trim(),
    documentId,
    createdAt: now,
  }
  const reply: ScopeMessage = {
    id: `msg-${randomUUID()}`,
    projectId: project.id,
    clientId: project.clientId,
    documentId,
    role: 'ai',
    text: qa.answer,
    qa,
    sources: qa.citations,
    createdAt: now,
  }
  db.messages.push(user, reply)
  save()
  return reply
}

export async function projectChat(
  project: ProjectRecord,
  message: string,
): Promise<{ text: string; planned: boolean; documentId?: string; citations?: Citation[] }> {
  const text = message.trim()
  if (isChatQuestion(text) || isKeywordLookup(text)) {
    const stored = askVectors(project.clientId, project.id, text, 4)
    const fromVectors = closestHits(stored.hits).map(asRagChunk)
    const retrieved =
      fromVectors.length > 0
        ? fromVectors
        : retrieveChunks(
            db.chunks.filter((chunk) => chunk.projectId === project.id),
            project.clientId,
            project.id,
            text,
            4,
          )
    const rag = ragAnswer(text, retrieved)
    if (retrieved.length === 0) return { text: rag.answer, planned: false, citations: [] }
    const spoken = await speakWithCursor(text, retrieved)
    const answer = spoken.startsWith('Cursor could not answer') ? rag.answer : spoken
    return { text: answer, planned: false, citations: rag.citations }
  }
  const saved = addDocument(project, promptFileName(), text)
  if (!saved.ok || saved.document.status !== 'ready') {
    const reason = saved.ok ? saved.document.error : saved.message
    return { text: reason || 'I could not use that prompt.', planned: false }
  }
  const brief = projectBrief(project.id, saved.document.id)
  const plan = projectPlan(project, saved.document.id)
  const stories = listStories(project.id, saved.document.id)
  const planned = planSpeech(brief, plan.totalHours, stories)
  const reply = await speakWithCursor(`The user described new work: ${text}`, [{ docName: saved.document.name, sectionOrPage: 'Plan', content: planned }])
  return { text: reply, planned: true, documentId: saved.document.id }
}

async function speakWithCursor(question: string, hits: { docName: string; sectionOrPage: string; content: string }[]): Promise<string> {
  try {
    return await answerWithCursor(
      question,
      hits.map((hit) => ({ docName: hit.docName, section: hit.sectionOrPage, content: hit.content })),
    )
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Cursor could not answer.'
    console.error(detail)
    return `Cursor could not answer. ${detail}`
  }
}

function closestHits(hits: VectorChunk[]): VectorChunk[] {
  if (hits.length === 0) return hits
  const scored = hits as Array<VectorChunk & { score?: number }>
  const best = Math.max(...scored.map((hit) => Number(hit.score ?? 0)))
  const close = scored.filter((hit) => best - Number(hit.score ?? 0) <= 0.06)
  return close.length > 0 ? close : [scored[0]]
}

function asRagChunk(hit: VectorChunk): RagChunk {
  return {
    id: hit.id,
    clientId: hit.clientId,
    projectId: hit.projectId,
    docName: hit.docName,
    docType: hit.docType,
    sectionOrPage: hit.sectionOrPage,
    content: hit.content,
    quoteSnippet: hit.quoteSnippet || hit.content.slice(0, 280),
  }
}

function scopeFromChunks(chunks: RagChunk[]): ScopeStatus {
  const sections = chunks.map((chunk) => chunk.sectionOrPage.toLowerCase())
  const out = sections.some((section) => section.includes('out of scope'))
  const included = sections.some((section) => section.startsWith('in scope'))
  const open = sections.some((section) => section.startsWith('open'))
  if (out && included) return 'ambiguous'
  if (out) return 'out_of_scope'
  if (included) return 'in_scope'
  if (open) return 'ambiguous'
  return 'ambiguous'
}

function chunkUploadedAt(chunk: ChunkRecord): string {
  return db.documents.find((doc) => doc.id === chunk.docId)?.uploadedAt ?? ''
}

function syncProjectVectors(projectId: string): void {
  const chunks = db.chunks
    .filter((chunk) => chunk.projectId === projectId)
    .map((chunk) => ({ ...chunk, uploadedAt: chunkUploadedAt(chunk) }))
  const clientId = chunks[0]?.clientId ?? db.projects.find((project) => project.id === projectId)?.clientId
  if (!clientId) return
  indexVectors(projectId, clientId, chunks)
}

function isKeywordLookup(text: string): boolean {
  const words = text.split(/\s+/).filter(Boolean)
  if (words.length === 0 || words.length > 3) return false
  return !/\b(is|are|was|were|shall|must|should|need|needs|will|can|could|lets|allow)\b/i.test(text)
}

function isChatQuestion(text: string): boolean {
  if (/[?？]\s*$/.test(text)) return true
  return /^(what|who|whom|whose|why|how|when|where|which|is|are|am|can|could|do|does|did|should|will)\b/i.test(text)
}

function promptFileName(): string {
  const now = new Date()
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][now.getMonth()]
  const pad = (value: number) => String(value).padStart(2, '0')
  return `Prompt ${now.getDate()} ${month} ${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}.txt`
}

function planSpeech(brief: ScopeBrief, hours: number, stories: DraftStory[]): string {
  if (stories.length === 0) {
    const pending = brief.openQuestions[0]
    return pending
      ? `I stored that in the vector database. Nothing new to estimate yet. Still to confirm: ${pending}`
      : 'I stored that in the vector database, but I could not turn it into work tickets. Say what someone can do, what is left out, or what still needs a decision.'
  }
  const count = `${stories.length} work ${stories.length === 1 ? 'ticket' : 'tickets'}`
  const parts = [`I've stored that in the vector database and planned it as ${count}, about ${hours} hours. The other tabs now follow this prompt.`]
  if (brief.inScope.length > 0) parts.push(`In scope: ${brief.inScope.slice(0, 4).join('; ')}.`)
  if (brief.outOfScope.length > 0) parts.push(`Left out: ${brief.outOfScope.slice(0, 4).join('; ')}.`)
  if (brief.openQuestions.length > 0) parts.push(`Still to confirm: ${brief.openQuestions.slice(0, 2).join(' ')}`)
  parts.push(stories.slice(0, 5).map((story) => `${story.issueKey}: ${story.title} (${story.storyPoints * 6} h)`).join('. ') + '.')
  return parts.join(' ')
}

export function generateStories(
  project: ProjectRecord,
  docIds: string[] | undefined,
  granularity: 'flat' | 'epics',
  topic?: string,
): { added: number; stories: GeneratedUserStory[]; note?: string } {
  const docs = readyDocs(project.id).filter((doc) => !docIds || docIds.length === 0 || docIds.includes(doc.id))
  let note: string | undefined
  if (topic && /\b(sso|saml|single sign-on|single sign on)\b/i.test(topic)) {
    const qa = groundQuestion(topic, retrieveChunks(db.chunks, project.clientId, project.id, topic))
    if (qa.scopeStatus !== 'in_scope') {
      note = 'SSO was not turned into a story. The documents do not confirm it is in scope.'
    }
  }
  const analysis = analyzeDocuments(docs.map((doc) => ({ name: doc.name, text: doc.text })))
  const seen = new Set(db.stories.filter((story) => story.projectId === project.id).map((story) => story.fingerprint))
  const structured: GeneratedUserStory[] = []
  let added = 0
  if (granularity === 'epics') {
    for (const doc of docs) {
      const fingerprint = `epic:${doc.id}`
      if (seen.has(fingerprint)) continue
      seen.add(fingerprint)
      const epic: GeneratedStory = {
        title: `Epic: ${doc.name}`,
        persona: 'delivery lead',
        want: `the stories from ${doc.name} grouped on this board`,
        benefit: 'the backlog stays traceable to that document',
        acceptanceCriteria: ['Child stories cite this document.', 'The epic is not pushed on its own if it has no children.'],
        points: 1,
        hours: 6,
        priority: 'should',
        fingerprint,
        sourceName: doc.name,
        sourceExcerpt: doc.summarySnippet,
      }
      structured.push(toStructuredStory(epic, 'Task'))
      db.stories.push(makeStory(project, epic, 'Task', [`Groups the stories generated from ${doc.name}.`]))
      added += 1
    }
  }
  for (const generated of analysis.stories) {
    if (note && /\b(sso|saml|single sign-on|single sign on)\b/i.test(`${generated.title} ${generated.sourceExcerpt}`)) continue
    structured.push(toStructuredStory(generated))
    if (seen.has(generated.fingerprint)) continue
    seen.add(generated.fingerprint)
    const assumptions = generated.priority === 'could' ? ['The source marked this as optional.'] : []
    if (granularity === 'epics') assumptions.push(`Grouped under the epic for ${generated.sourceName}.`)
    db.stories.push(makeStory(project, generated, 'Story', assumptions))
    added += 1
  }
  save()
  let stories = validateStories(structured)
  if (note) return { added, stories: [], note }
  if (topic) {
    const terms = topic.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 3)
    const matched = stories.filter((story) =>
      terms.some((term) => `${story.title} ${story.iWant} ${story.asA}`.toLowerCase().includes(term)),
    )
    if (matched.length > 0) stories = matched
  }
  return { added, stories, note }
}

export function updateStory(
  projectId: string,
  storyId: string,
  patch: Partial<Pick<DraftStory, 'title' | 'userStory' | 'acceptanceCriteria' | 'storyPoints' | 'priority' | 'issueType' | 'status'>>,
): DraftStory | { error: string } | undefined {
  const story = db.stories.find((item) => item.id === storyId && item.projectId === projectId)
  if (!story) return undefined
  if (story.status === 'pushed') return { error: 'Pushed issues stay as they were sent.' }
  if (patch.title !== undefined) story.title = patch.title.trim() || story.title
  if (patch.userStory !== undefined) story.userStory = patch.userStory
  if (patch.acceptanceCriteria !== undefined) {
    story.acceptanceCriteria = patch.acceptanceCriteria.map((line) => line.trim()).filter(Boolean)
  }
  if (patch.storyPoints !== undefined && POINT_SCALE.includes(patch.storyPoints as (typeof POINT_SCALE)[number])) {
    story.storyPoints = patch.storyPoints
  }
  if (patch.priority) story.priority = patch.priority
  if (patch.issueType) story.issueType = patch.issueType
  if (patch.status === 'draft' || patch.status === 'approved') story.status = patch.status
  save()
  return publicStory(story)
}

export function storyFromMessage(project: ProjectRecord, messageId: string): DraftStory | { error: string } {
  const message = db.messages.find((item) => item.id === messageId && item.projectId === project.id)
  if (!message) return { error: 'That answer is not on this project.' }
  if (message.role !== 'ai') return { error: 'Only an answer can become a story.' }
  const lines = message.text.split('\n').map((line) => line.trim()).filter(Boolean)
  const bullet = lines.find((line) => /^[•-]/.test(line))
  const title = bullet ?? lines.find((line) => !line.endsWith(':')) ?? lines[0] ?? 'Story from scope answer'
  const story = makeStory(
    project,
    {
      title: title.replace(/^[^A-Za-z0-9]+/, '').slice(0, 90),
      persona: 'user',
      want: 'the behavior described in the scope answer',
      benefit: 'the backlog reflects a checked reading of the document',
      acceptanceCriteria: (message.sources ?? []).slice(0, 3).map((source) => source.excerpt).concat(['A reviewer confirms the cited passage before approval.']),
      points: 3,
      hours: 18,
      priority: 'should',
      fingerprint: `answer:${message.id}`,
      sourceName: message.sources?.[0]?.docName ?? 'Scope answer',
      sourceExcerpt: message.text.slice(0, 400),
    },
    'Story',
    ['Created from a scope answer. Confirm it before approval.'],
  )
  story.userStory = message.text.slice(0, 700)
  db.stories.push(story)
  save()
  return publicStory(story)
}

export function regenerateStory(project: ProjectRecord, storyId: string, note: string): DraftStory | { error: string } | undefined {
  const story = db.stories.find((item) => item.id === storyId && item.projectId === project.id)
  if (!story) return undefined
  if (story.status === 'pushed') return { error: 'Pushed issues are not regenerated.' }
  const trimmed = note.trim()
  if (trimmed) story.assumptions = [...story.assumptions, `PM note: ${trimmed}`]
  if (/\bsplit\b/i.test(trimmed)) {
    const base = story.title.replace(/^(Frontend|Backend):\s*/i, '')
    story.title = `Frontend: ${base}`
    story.issueType = 'Story'
    const fingerprint = `split:${story.id}`
    const exists = db.stories.some((item) => item.fingerprint === fingerprint)
    if (!exists) {
      db.stories.push(
        makeStory(project, {
          title: `Backend: ${base}`,
          persona: 'engineer',
          want: story.sourceExcerpt || base,
          benefit: 'the server side of this story can be estimated on its own',
          acceptanceCriteria: ['The backend behavior matches the source passage.', 'The frontend story does not hide this work.'],
          points: story.storyPoints as GeneratedStory['points'],
          hours: story.storyPoints * 6,
          priority: 'should',
          fingerprint,
          sourceName: 'PM split',
          sourceExcerpt: story.sourceExcerpt,
        }, 'Task', [`Split from ${story.issueKey}.`, `PM note: ${trimmed}`]),
      )
    }
  }
  save()
  return publicStory(story)
}

export function bulkStories(
  projectId: string,
  action: 'approve' | 'delete',
  storyIds: string[],
): { changed: number } {
  let changed = 0
  if (action === 'approve') {
    for (const story of db.stories) {
      if (story.projectId === projectId && storyIds.includes(story.id) && story.status === 'draft') {
        story.status = 'approved'
        changed += 1
      }
    }
  } else {
    const removable = new Set(
      db.stories
        .filter((story) => story.projectId === projectId && storyIds.includes(story.id) && story.status !== 'pushed')
        .map((story) => story.id),
    )
    changed = removable.size
    db.stories = db.stories.filter((story) => !removable.has(story.id))
  }
  save()
  return { changed }
}

export function classifyPush(project: ProjectRecord, storyIds: string[]): {
  ready: Array<{
    id: string
    issueKey: string
    title: string
    userStory: string
    acceptanceCriteria: string[]
    storyPoints: number
    issueType: 'Story' | 'Task'
  }>
  failed: PushResult['failed']
} {
  const credential = boardCredential(project.clientId)
  const ready: Array<{
    id: string
    issueKey: string
    title: string
    userStory: string
    acceptanceCriteria: string[]
    storyPoints: number
    issueType: 'Story' | 'Task'
  }> = []
  const failed: PushResult['failed'] = []
  if (!credential.ok) {
    return { ready, failed: storyIds.map((storyId) => ({ storyId, title: 'Story', reason: credential.message })) }
  }
  for (const storyId of storyIds) {
    const story = db.stories.find((item) => item.id === storyId && item.projectId === project.id)
    if (!story) {
      failed.push({ storyId, title: 'Unknown story', reason: 'That story is not on this project.' })
      continue
    }
    if (story.status === 'pushed') {
      failed.push({ storyId, title: story.title, reason: `${story.issueKey} was already pushed.` })
      continue
    }
    if (story.status !== 'approved') {
      failed.push({ storyId, title: story.title, reason: 'Approve the story before pushing it.' })
      continue
    }
    if (!story.title.trim() || story.acceptanceCriteria.length === 0) {
      failed.push({ storyId, title: story.title || story.issueKey, reason: 'A title and at least one acceptance line are required.' })
      continue
    }
    ready.push({
      id: story.id,
      issueKey: story.issueKey,
      title: story.title,
      userStory: story.userStory,
      acceptanceCriteria: story.acceptanceCriteria,
      storyPoints: story.storyPoints,
      issueType: story.issueType === 'Bug' ? 'Task' : story.issueType,
    })
  }
  return { ready, failed }
}

export function completePush(projectId: string, storyId: string, externalKey: string): void {
  const story = db.stories.find((item) => item.id === storyId && item.projectId === projectId)
  if (!story || story.status === 'pushed') return
  story.status = 'pushed'
  story.pushedAt = new Date().toISOString()
  story.externalTicketId = externalKey
  story.issueKey = externalKey
  save()
}

export function addDiffStories(
  project: ProjectRecord,
  drafts: Array<{
    fingerprint: string
    title: string
    userStory: string
    acceptanceCriteria: string[]
    points: 1 | 2 | 3 | 5 | 8 | 13
    issueType: 'Story' | 'Task'
    assumptions: string[]
  }>,
): { added: number } {
  let added = 0
  for (const draft of drafts) {
    if (db.stories.some((story) => story.projectId === project.id && story.fingerprint === draft.fingerprint)) continue
    const story = makeStory(
      project,
      {
        title: draft.title,
        persona: 'client user',
        want: 'the updated section delivered as written',
        benefit: 'the updated statement of work is what gets built',
        acceptanceCriteria: draft.acceptanceCriteria,
        points: draft.points,
        hours: draft.points * 6,
        priority: 'should',
        fingerprint: draft.fingerprint,
        sourceName: 'SOW v2',
        sourceExcerpt: draft.userStory,
      },
      draft.issueType,
      draft.assumptions,
    )
    story.userStory = draft.userStory
    db.stories.push(story)
    added += 1
  }
  save()
  return { added }
}

function readyDocs(projectId: string): DocRecord[] {
  return db.documents.filter((doc) => doc.projectId === projectId && doc.status === 'ready')
}

function makeStory(
  project: ProjectRecord,
  generated: GeneratedStory,
  issueType: IssueType,
  assumptions: string[],
): StoryRecord {
  const priority: PriorityLevel = generated.priority === 'must' ? 'High' : generated.priority === 'could' ? 'Low' : 'Medium'
  const want = generated.want.replace(/\.$/, '')
  const benefit = generated.benefit.replace(/\.$/, '')
  const verb = /^the\b/i.test(want) ? 'I want' : 'I want to'
  return {
    id: `story-${randomUUID()}`,
    clientId: project.clientId,
    projectId: project.id,
    issueKey: nextKey(project),
    issueType,
    priority,
    title: generated.title,
    userStory: `As a ${generated.persona}, ${verb} ${want}, so that ${benefit}.`,
    acceptanceCriteria: generated.acceptanceCriteria,
    storyPoints: generated.points,
    status: 'draft',
    rationale: `Drawn from ${generated.sourceName}. ${generated.points} points on the client's ${scaleOf(project)} scale.`,
    assumptions,
    fingerprint: generated.fingerprint,
    sourceExcerpt: generated.sourceExcerpt,
  }
}

function scaleOf(project: ProjectRecord): EstimationScale {
  return db.clients.find((client) => client.id === project.clientId)?.estimationScale ?? 'points'
}

function nextKey(project: ProjectRecord): string {
  const current = db.sequences[project.id] ?? 101
  db.sequences[project.id] = current + 1
  return `${project.key}-${current}`
}

function snippet(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > 180 ? `${flat.slice(0, 177).replace(/\s+\S*$/, '')}…` : flat
}

function quoteSnippet(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= 180) return flat
  const cut = flat.slice(0, 180)
  const lastSpace = cut.lastIndexOf(' ')
  return lastSpace > 80 ? cut.slice(0, lastSpace) : cut
}

function chunkDocument(doc: DocRecord): ChunkRecord[] {
  const parsed = piecesForIndex(doc.text)
  const parts = parsed.length > 0 ? parsed : [{ section: 'Document', content: doc.text.trim() }].filter((part) => part.content.length > 0)
  const chunks: ChunkRecord[] = []
  let sequence = db.chunks.filter((chunk) => chunk.docType === doc.docType).length
  for (const part of parts) {
    for (const window of windows(part.content, 560, 80)) {
      sequence += 1
      chunks.push({
        id: `chk_${doc.docType}_${String(sequence).padStart(2, '0')}`,
        docId: doc.id,
        clientId: doc.clientId,
        projectId: doc.projectId,
        docName: doc.name,
        docType: doc.docType,
        sectionOrPage: part.section,
        content: window,
        quoteSnippet: quoteSnippet(window),
      })
    }
  }
  return chunks
}

function windows(text: string, size: number, overlap: number): string[] {
  if (text.length <= size) return [text]
  const parts: string[] = []
  let start = 0
  while (start < text.length) {
    const end = Math.min(text.length, start + size)
    const slice = text.slice(start, end).trim()
    if (slice.length >= 20) parts.push(slice)
    if (end === text.length) break
    start = end - overlap
  }
  return parts
}

function storySource(story: StoryRecord): string | undefined {
  return story.rationale.match(/^Drawn from (.+?)\. /)?.[1]
}

function reconcileProject(project: ProjectRecord, clearMessages = false): void {
  const docs = readyDocs(project.id)
  db.chunks = db.chunks.filter((chunk) => chunk.projectId !== project.id)
  for (const doc of docs) db.chunks.push(...chunkDocument(doc))
  const names = new Set(docs.map((doc) => doc.name))
  const live = new Set(
    analyzeDocuments(docs.map((doc) => ({ name: doc.name, text: doc.text }))).stories.map((story) => story.fingerprint),
  )
  const staleMessages = db.messages.some((message) => {
    if (message.projectId !== project.id || message.role !== 'ai') return false
    const cites = message.qa?.citations ?? message.sources ?? []
    return cites.length === 0 || cites.some((cite) => !names.has(cite.docName))
  })
  if (clearMessages || staleMessages) db.messages = db.messages.filter((message) => message.projectId !== project.id)
  db.stories = db.stories.filter((story) => {
    if (story.projectId !== project.id) return true
    const source = storySource(story)
    return Boolean(source && names.has(source) && live.has(story.fingerprint))
  })
  generateStories(project, undefined, 'flat')
  pruneBoard(project)
  save()
  syncProjectVectors(project.id)
}

function pruneBoard(project: ProjectRecord): void {
  const boardFile = path.join(dataDir, 'board.json')
  try {
    const parsed = JSON.parse(readFileSync(boardFile, 'utf8')) as {
      tickets: { key: string; clientId: string; projectKey: string }[]
      sequences: Record<string, number>
    }
    const keys = new Set(db.stories.filter((story) => story.projectId === project.id).map((story) => story.issueKey))
    const tickets = parsed.tickets.filter(
      (ticket) => ticket.clientId !== project.clientId || ticket.projectKey !== project.key || keys.has(ticket.key),
    )
    if (tickets.length === parsed.tickets.length) return
    writeFileSync(boardFile, JSON.stringify({ ...parsed, tickets }, null, 2))
  } catch {
    // The mock board is created the first time a ticket is pushed.
  }
}

export function draftDiff(projectId: string, documentId?: string) {
  const project = db.projects.find((item) => item.id === projectId)
  const docs = docsFor(projectId, documentId)
  const brief = analyzeDocuments(docs.map((doc) => ({ name: doc.name, text: doc.text }))).brief
  const changes = [
    ...brief.inScope.map((line, index) => ({
      sectionId: `in-${index + 1}`,
      heading: clipHeading(line),
      changeKind: 'added' as const,
      summary: 'In this draft.',
      afterText: line,
      requiresChangeOrder: false,
    })),
    ...brief.outOfScope.map((line, index) => ({
      sectionId: `out-${index + 1}`,
      heading: clipHeading(line),
      changeKind: 'removed' as const,
      summary: 'Left out of this draft.',
      beforeText: line,
      requiresChangeOrder: false,
    })),
    ...brief.openQuestions.map((line, index) => ({
      sectionId: `q-${index + 1}`,
      heading: clipHeading(line),
      changeKind: 'modified' as const,
      summary: 'Pending confirmation with the client.',
      afterText: line,
      requiresChangeOrder: true,
    })),
  ]
  return {
    clientId: project?.clientId ?? '',
    fromVersion: 'draft',
    toVersion: docs.map((doc) => doc.name).join(', ') || 'none',
    changes,
  }
}

function clipHeading(line: string): string {
  return line.length > 72 ? `${line.slice(0, 69).replace(/\s+\S*$/, '')}…` : line
}

export function projectPlan(project: ProjectRecord, documentId?: string): ProjectPlan {
  const client = db.clients.find((item) => item.id === project.clientId)
  const name = documentName(project.id, documentId)
  const stories = db.stories
    .filter((story) => story.projectId === project.id && (!name || storySource(story) === name))
    .slice()
    .sort((a, b) => a.issueKey.localeCompare(b.issueKey))
  let cursor = new Date('2026-12-01T00:00:00.000Z')
  const timeline = stories.map((story) => {
    const start = cursor
    const end = addWeekdays(start, Math.max(story.storyPoints - 1, 0))
    cursor = addWeekdays(end, 1)
    return {
      issueKey: story.issueKey,
      title: story.title,
      hours: (client?.estimationScale === 'hours' ? story.storyPoints * 6 : story.storyPoints),
      start: formatDay(start),
      end: formatDay(end),
      status: story.status,
    }
  })
  const totalHours = timeline.reduce((sum, item) => sum + item.hours, 0)
  const deliveryDate = timeline.length > 0 ? timeline[timeline.length - 1].end : '18 Dec 2026'
  const demoDate = formatDay(cursor)
  const brief = projectBrief(project.id, documentId)
  const included = brief.inScope.slice(0, 4)
  const excluded = brief.outOfScope.slice(0, 3)
  return {
    timeline,
    totalHours,
    milestones: [
      { name: 'Client requirement received', date: '24 Nov 2026', status: 'done', detail: 'The client requirement is indexed for this project.' },
      { name: 'Technical Q&A', date: '27 Nov 2026', status: 'current', detail: 'Open questions are answered from the current requirement before scope is locked.' },
      { name: 'Scope agreed', date: '2 Dec 2026', status: 'upcoming', detail: excluded.length > 0 ? `Left out: ${excluded.join('; ')}.` : 'In-scope work is separated from anything the requirement leaves out.' },
      { name: 'Estimation approved', date: '4 Dec 2026', status: 'upcoming', detail: 'Each work ticket is estimated at 6 hours per point.' },
      { name: 'Work tickets on the board', date: '5 Dec 2026', status: 'upcoming', detail: `Approved tickets are pushed to the ${project.key} board.` },
      { name: 'Delivery', date: deliveryDate, status: 'upcoming', detail: 'The last estimated ticket finishes, and the build is handed to the client.' },
      { name: 'Client demo', date: demoDate, status: 'upcoming', detail: 'ViitorCloud walks the client through the work drawn from the current requirement.' },
    ],
    delivery: [
      { name: 'Staging site', status: 'planned', detail: included[0] ? `Staging covers: ${included[0]}` : 'A staging site the client can open for the work in the requirement.' },
      { name: 'Release notes', status: 'planned', detail: excluded.length > 0 ? `Notes include what was left out: ${excluded.join('; ')}.` : 'Notes are taken from the pushed work tickets.' },
      { name: 'Handover', status: 'planned', detail: 'A handover session and a two-week support window after delivery.' },
    ],
    demo: {
      date: `${demoDate}, 11:00`,
      audience: 'The client lead and the ViitorCloud delivery manager',
      agenda: included.length > 0 ? included : ['Walk through the work that is in scope in the current requirement.'],
      notes: 'The demo follows the current requirement. A work ticket is shown on the board only after it is approved.',
    },
  }
}

function addWeekdays(start: Date, days: number): Date {
  const date = new Date(start)
  let left = days
  while (left > 0) {
    date.setUTCDate(date.getUTCDate() + 1)
    const day = date.getUTCDay()
    if (day !== 0 && day !== 6) left -= 1
  }
  return date
}

function formatDay(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(date)
}


function seed(): void {
  const company: ClientRecord = {
    id: 'viitorcloud',
    name: 'ViitorCloud Technology',
    slug: 'viitorcloud',
    estimationScale: 'hours',
    siteLabel: 'viitorcloud.atlassian.net',
  }
  const itProject: ProjectRecord = {
    id: 'it-project',
    clientId: 'viitorcloud',
    name: 'IT Project',
    status: 'active',
    key: 'ITP',
  }
  db = {
    clients: [company],
    projects: [itProject],
    documents: [],
    chunks: [],
    messages: [],
    stories: [],
    sequences: {},
  }
  addDocument(itProject, 'ViitorCloud_SOW_v1.md', IT_PROJECT_SOW)
  addDocument(itProject, 'Auth_Spec.md', IT_PROJECT_SPEC)
  addDocument(itProject, 'Kickoff_Notes_Nov12.txt', IT_PROJECT_NOTES)
  generateStories(itProject, undefined, 'flat')
  const stories = db.stories.filter((story) => story.projectId === itProject.id)
  if (stories[0]) {
    stories[0].status = 'pushed'
    stories[0].pushedAt = '2026-11-24T10:00:00.000Z'
    stories[0].externalTicketId = stories[0].issueKey
  }
  if (stories[1]) stories[1].status = 'approved'
  ask(itProject, 'Is SSO in scope?')
  save()
}

export function resetWorkspace(): void {
  seed()
}

const IT_PROJECT_SOW = `ViitorCloud Technology IT Project
Statement of work

Overview
A client sent ViitorCloud Technology a requirement for an IT project. Phase 1 is an internal portal where employees raise IT requests, the service desk assigns them, and managers can see the delivery date.

Section 4.2 - Authentication
Phase 1 sign-in is company email and password. Single sign-on, including SAML, is Phase 2 and is not in this statement of work.

In scope
- Employees can sign in with a company email and password.
- Employees can raise an IT request with a category, a description, and one attachment.
- The service desk can assign a request to an engineer and set a priority.
- Engineers can move a request through new, in progress, waiting, and resolved.
- Managers can see open requests and the agreed delivery date for each one.
- The team can schedule a client demo once the request is resolved.

Out of scope
- Single sign-on is not included in phase 1.
- A native mobile app will not be built in this phase.
- Hardware purchasing stays in the existing procurement tool.

Assumptions
- The client directory already lists active employees and their department.
- Each request belongs to one department in this phase.

Open questions
- Which request categories are required on day one?
`

const IT_PROJECT_SPEC = `Authentication specification

Section 2 - Sessions
The service must reject an unknown password and create no session.
Email and password are the only phase 1 credentials. This spec does not define SAML endpoints.

Section 3 - Requests
The service must keep the category, description, and attachment on the IT request.
`

const IT_PROJECT_NOTES = `Kickoff notes
12 Nov 2026

Decisions
The client asked for SAML login during the kickoff. The room did not agree to add it. The statement of work still lists single sign-on as Phase 2.

Open questions
- How many years of closed requests must remain searchable?
`

const existing = stored()
if (existing) {
  db = existing
  for (const project of db.projects) reconcileProject(project)
} else seed()
