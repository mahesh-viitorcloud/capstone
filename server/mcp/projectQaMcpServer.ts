import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { groundQuestion, retrieveChunks } from '../rag.ts'
import type { RagChunk } from '../rag.ts'
import { detectScopeChanges } from './scopeChangeDetector.ts'
import { sowVersion } from './sowVersions.ts'

const workspaceFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/workspace.json')

function loadChunks(): RagChunk[] {
  try {
    const parsed = JSON.parse(readFileSync(workspaceFile, 'utf8')) as { chunks?: RagChunk[] }
    return Array.isArray(parsed.chunks) ? parsed.chunks : []
  } catch {
    return []
  }
}

const server = new McpServer({ name: 'project-qa-mcp-server', version: '1.0.0' })

server.registerTool(
  'query_project_scope',
  {
    description: 'Answer a scope question for one client from that client’s SOW, specs, and meeting notes, with citations',
    inputSchema: {
      clientId: z.string().min(1),
      projectId: z.string().optional(),
      question: z.string().min(1),
    },
  },
  async ({ clientId, projectId, question }) => {
    const chunks = loadChunks().filter((chunk) => chunk.clientId === clientId && (!projectId || chunk.projectId === projectId))
    const project = projectId ?? chunks[0]?.projectId ?? ''
    const retrieved = retrieveChunks(chunks, clientId, project, question)
    const result = groundQuestion(question, retrieved)
    return { content: [{ type: 'text', text: JSON.stringify({ clientId, projectId: project, ...result }) }] }
  },
)

server.registerTool(
  'detect_sow_scope_changes',
  {
    description: 'Compare two SOW versions for one client and list added, removed, and modified sections',
    inputSchema: {
      clientId: z.string().min(1),
      fromVersion: z.string().optional(),
      toVersion: z.string().optional(),
    },
  },
  async ({ clientId, fromVersion, toVersion }) => {
    const from = fromVersion ?? 'v1'
    const to = toVersion ?? 'v2'
    const v1 = sowVersion(clientId, from)
    const v2 = sowVersion(clientId, to)
    if (!v1 || !v2) {
      return {
        isError: true,
        content: [{ type: 'text' as const, text: `Missing SOW version(s) for ${clientId}: ${from} -> ${to}` }],
      }
    }
    return { content: [{ type: 'text' as const, text: JSON.stringify(detectScopeChanges(v1, v2)) }] }
  },
)

async function main() {
  const transport = new StdioServerTransport()
  await server.connect(transport)
}

main().catch((error) => {
  console.error('Project Q&A MCP server error:', error)
  process.exit(1)
})
