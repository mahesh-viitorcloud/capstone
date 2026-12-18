import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { z } from 'zod'

const envFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env')
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const separator = line.indexOf('=')
    if (separator <= 0) continue
    const name = line.slice(0, separator).trim()
    const value = line.slice(separator + 1).trim().replace(/^['"]|['"]$/g, '')
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || !value) continue
    if (name !== 'CURSOR_API_KEY' && name in process.env && process.env[name]) continue
    process.env[name] = value
  }
}
import { textFromPdf } from './pdf.ts'
import { mcpClient } from './mcp/orchestrator.ts'
import { buildQualityReport } from './mcp/quality.ts'
import { groundQuestion, retrieveChunks } from './rag.ts'
import {
  addDocument,
  ask,
  bulkStories,
  findProject,
  generateStories,
  listChunks,
  listClients,
  listDocuments,
  listMessages,
  listProjects,
  listStories,
  classifyPush,
  completePush,
  draftDiff,
  projectBrief,
  projectChat,
  projectPlan,
  regenerateStory,
  resetWorkspace,
  storyFromMessage,
  updateStory,
  deleteDocument,
} from './db'

const PORT = Number(process.env.API_PORT ?? process.env.PORT ?? 8787)


const SESSIONS: Record<string, { pmName: string; clientIds: string[] }> = {
  'demo-pm': { pmName: 'ViitorCloud PM', clientIds: ['viitorcloud'] },
}

const askBody = z.object({ question: z.string().trim().min(1).max(2000), documentId: z.string().optional() })
const uploadBody = z
  .object({
    filename: z.string().trim().min(1).max(180),
    text: z.string().max(200_000).optional(),
    pdfBase64: z.string().max(12_000_000).optional(),
  })
  .refine((body) => body.text !== undefined || body.pdfBase64 !== undefined, { message: 'Send PDF or text.' })
const generateBody = z.object({
  docIds: z.array(z.string()).optional(),
  granularity: z.enum(['flat', 'epics']).optional(),
  promptOrTopic: z.string().trim().max(500).optional(),
  projectId: z.string().min(1).optional(),
  clientId: z.string().optional(),
})
const patchBody = z.object({
  title: z.string().max(180).optional(),
  userStory: z.string().max(4000).optional(),
  acceptanceCriteria: z.array(z.string().max(500)).max(12).optional(),
  storyPoints: z.number().optional(),
  priority: z.enum(['High', 'Medium', 'Low']).optional(),
  issueType: z.enum(['Story', 'Task', 'Bug']).optional(),
  status: z.enum(['draft', 'approved']).optional(),
})
const messageBody = z.object({ messageId: z.string().min(1) })
const noteBody = z.object({ note: z.string().max(500).optional() })
const bulkBody = z.object({
  action: z.enum(['approve', 'delete']),
  storyIds: z.array(z.string()).min(1),
})
const pushBody = z.object({ storyIds: z.array(z.string()).min(1) })

type Session = { pmName: string; clientIds: string[] }

const app = express()
app.use(express.json({ limit: '12mb' }))

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.use('/api', (req, res, next) => {
  const header = req.header('authorization') ?? ''
  const token = header.replace(/^Bearer\s+/i, '')
  const session = SESSIONS[token]
  if (!session) {
    res.status(401).json({ message: 'This demo session was not recognized.' })
    return
  }
  res.locals.session = session
  next()
})

app.get('/api/session', (_req, res) => {
  res.json(sessionOf(res))
})

app.post('/api/session/reset', (_req, res) => {
  resetWorkspace()
  res.json({ ok: true })
})

app.get('/api/clients', (_req, res) => {
  res.json(listClients(sessionOf(res).clientIds))
})

app.get('/api/clients/:clientId/projects', (req, res) => {
  const clientId = req.params.clientId
  if (!sessionOf(res).clientIds.includes(clientId)) {
    res.status(404).json({ message: 'That client is not on this session.' })
    return
  }
  res.json(listProjects(clientId))
})

app.get('/api/projects/:projectId/documents', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  res.json(listDocuments(project.id))
})

app.post('/api/projects/:projectId/documents', async (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  const parsed = uploadBody.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ message: 'Send a PDF or a text file.' })
    return
  }
  let text = parsed.data.text ?? ''
  if (parsed.data.pdfBase64 || parsed.data.filename.toLowerCase().endsWith('.pdf')) {
    try {
      const bytes = Buffer.from(parsed.data.pdfBase64 ?? '', 'base64')
      text = await textFromPdf(bytes)
    } catch (error) {
      res.status(400).json({ message: error instanceof Error ? error.message : 'That PDF could not be read.' })
      return
    }
  }
  const result = addDocument(project, parsed.data.filename, text)
  if (!result.ok) {
    res.status(400).json({ message: result.message })
    return
  }
  res.status(201).json(result.document)
})

app.delete('/api/projects/:projectId/documents/:documentId', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  const removed = deleteDocument(project.id, req.params.documentId)
  if (!removed) {
    res.status(404).json({ message: 'That document is not on this project.' })
    return
  }
  res.status(204).end()
})

app.get('/api/projects/:projectId/brief', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  res.json(projectBrief(project.id, queryId(req)))
})

app.get('/api/projects/:projectId/plan', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  res.json(projectPlan(project, queryId(req)))
})

app.get('/api/projects/:projectId/messages', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  res.json(listMessages(project.id, queryId(req)))
})

app.post('/api/projects/:projectId/chat', async (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  const parsed = z.object({ message: z.string().trim().min(1).max(8000) }).safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ message: 'Type a message first.' })
    return
  }
  try {
    res.json(await projectChat(project, parsed.data.message))
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'The assistant could not answer.'
    console.error(detail)
    res.status(500).json({ message: detail })
  }
})

app.post('/api/projects/:projectId/ask', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  const parsed = askBody.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ message: 'Ask a question about this project.' })
    return
  }
  res.json(ask(project, parsed.data.question, parsed.data.documentId))
})

app.post('/api/projects/:projectId/stories/generate', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  const parsed = generateBody.safeParse(req.body ?? {})
  if (!parsed.success) {
    res.status(400).json({ message: 'Choose flat stories or epics and stories.' })
    return
  }
  res.json(generateStories(project, parsed.data.docIds, parsed.data.granularity ?? 'flat', parsed.data.promptOrTopic))
})

app.post('/api/rag/ask', (req, res) => {
  const parsed = askBody
    .extend({ projectId: z.string().min(1), clientId: z.string().optional() })
    .safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ message: 'Ask a question about this project.' })
    return
  }
  const project = authorize(res, parsed.data.projectId)
  if (!project) return
  if (parsed.data.clientId && parsed.data.clientId !== project.clientId) {
    res.status(404).json({ message: 'That client is not on this session.' })
    return
  }
  res.json(ask(project, parsed.data.question).qa)
})

app.post('/api/stories/generate', (req, res) => {
  const parsed = generateBody.safeParse(req.body ?? {})
  if (!parsed.success || !parsed.data.projectId) {
    res.status(400).json({ message: 'Choose a project and a topic.' })
    return
  }
  const project = authorize(res, parsed.data.projectId)
  if (!project) return
  if (parsed.data.clientId && parsed.data.clientId !== project.clientId) {
    res.status(404).json({ message: 'That client is not on this session.' })
    return
  }
  const result = generateStories(project, parsed.data.docIds, parsed.data.granularity ?? 'flat', parsed.data.promptOrTopic)
  res.json({ stories: result.stories, note: result.note })
})

app.get('/api/projects/:projectId/stories', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  res.json(listStories(project.id, queryId(req)))
})

app.patch('/api/projects/:projectId/stories/:storyId', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  const parsed = patchBody.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ message: 'That issue update was not valid.' })
    return
  }
  const result = updateStory(project.id, req.params.storyId, parsed.data)
  if (!result) {
    res.status(404).json({ message: 'That issue is not on this project.' })
    return
  }
  if ('error' in result) {
    res.status(409).json({ message: result.error })
    return
  }
  res.json(result)
})

app.post('/api/projects/:projectId/stories/from-answer', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  const parsed = messageBody.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ message: 'Choose an answer to turn into a story.' })
    return
  }
  const result = storyFromMessage(project, parsed.data.messageId)
  if ('error' in result) {
    res.status(400).json({ message: result.error })
    return
  }
  res.status(201).json(result)
})

app.post('/api/projects/:projectId/stories/:storyId/regenerate', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  const parsed = noteBody.safeParse(req.body ?? {})
  if (!parsed.success) {
    res.status(400).json({ message: 'The note is too long.' })
    return
  }
  const result = regenerateStory(project, req.params.storyId, parsed.data.note ?? '')
  if (!result) {
    res.status(404).json({ message: 'That issue is not on this project.' })
    return
  }
  if ('error' in result) {
    res.status(409).json({ message: result.error })
    return
  }
  res.json(result)
})

app.post('/api/projects/:projectId/stories/bulk', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  const parsed = bulkBody.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ message: 'Choose approve or delete, and at least one issue.' })
    return
  }
  res.json(bulkStories(project.id, parsed.data.action, parsed.data.storyIds))
})

app.post('/api/projects/:projectId/stories/push', async (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  const parsed = pushBody.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ message: 'Select at least one approved issue.' })
    return
  }
  const { ready, failed } = classifyPush(project, parsed.data.storyIds)
  const created: { storyId: string; issueKey: string }[] = []
  try {
    const mcp = await mcpClient()
    for (const story of ready) {
      try {
        const board = await mcp.createOrUpdateTicket({
          clientId: project.clientId,
          projectKey: project.key,
          key: story.issueKey,
          type: story.issueType,
          summary: story.title,
          description: `${story.userStory}\n\nAcceptance criteria:\n- ${story.acceptanceCriteria.join('\n- ')}`,
          storyPoints: story.storyPoints,
          status: 'To Do',
          sprintName: 'Sprint 1',
        })
        completePush(project.id, story.id, board.ticket.key)
        created.push({ storyId: story.id, issueKey: board.ticket.key })
      } catch (error) {
        failed.push({
          storyId: story.id,
          title: story.title,
          reason: error instanceof Error ? error.message : 'The ticketing server did not accept this ticket.',
        })
      }
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'The ticketing server is not available.'
    for (const story of ready) {
      if (!created.some((item) => item.storyId === story.id)) failed.push({ storyId: story.id, title: story.title, reason })
    }
  }
  res.json({ created, failed })
})

app.get('/api/projects/:projectId/sprint', async (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  try {
    const mcp = await mcpClient()
    res.json(await mcp.getSprintStatus(project.clientId, project.key, 'Sprint 1'))
  } catch (error) {
    res.status(502).json({ message: error instanceof Error ? error.message : 'Sprint status is unavailable.' })
  }
})

app.get('/api/projects/:projectId/scope-diff', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  res.json(draftDiff(project.id, queryId(req)))
})

app.post('/api/projects/:projectId/scope-diff/stories', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  const documentId = typeof req.body?.documentId === 'string' ? req.body.documentId : undefined
  const result = generateStories(project, documentId ? [documentId] : undefined, 'flat')
  res.json({ added: result.added })
})

app.get('/api/projects/:projectId/quality', (req, res) => {
  const project = authorize(res, req.params.projectId)
  if (!project) return
  const documentId = queryId(req)
  const chunks = listChunks(project.id).filter((chunk) => !documentId || chunk.docId === documentId)
  res.json(
    buildQualityReport(
      project.clientId,
      project.id,
      listStories(project.id, documentId),
      (question) => groundQuestion(question, retrieveChunks(chunks, project.clientId, project.id, question)),
      projectBrief(project.id, documentId),
    ),
  )
})

app.listen(PORT, '127.0.0.1', () => {
  console.log(`API listening on http://127.0.0.1:${PORT}`)
})



function queryId(req: express.Request): string | undefined {
  const value = req.query.documentId
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function sessionOf(res: express.Response): Session {
  return res.locals.session as Session
}

function authorize(res: express.Response, projectId: string) {
  const project = findProject(projectId)
  if (!project || !sessionOf(res).clientIds.includes(project.clientId)) {
    res.status(404).json({ message: 'That project is not on this session.' })
    return undefined
  }
  return project
}
