import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { ScopeDiffReport } from './scopeChangeDetector.ts'
import type { SprintStatus } from './mockBoardApi.ts'

export interface BoardTicketResult {
  action: 'created' | 'updated'
  ticket: {
    key: string
    clientId: string
    projectKey: string
    sprintName: string
    type: 'Story' | 'Task'
    summary: string
    description: string
    storyPoints: number
    status: 'To Do' | 'In Progress' | 'Done'
    updatedAt: string
  }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

export class ScopeMcpClient {
  private qaClient = new Client({ name: 'scope-app-qa-client', version: '1.0.0' })
  private ticketClient = new Client({ name: 'scope-app-ticket-client', version: '1.0.0' })
  private qaTransport: StdioClientTransport
  private ticketTransport: StdioClientTransport

  constructor() {
    this.qaTransport = transport('server/mcp/projectQaMcpServer.ts')
    this.ticketTransport = transport('server/mcp/ticketingMcpServer.ts')
  }

  async connect() {
    await this.qaClient.connect(this.qaTransport)
    await this.ticketClient.connect(this.ticketTransport)
  }

  async askProjectScope(clientId: string, question: string, projectId?: string) {
    const result = await this.qaClient.callTool({
      name: 'query_project_scope',
      arguments: { clientId, question, projectId },
    })
    return readJson<Record<string, unknown>>(result)
  }

  async detectSowChanges(clientId: string, fromVersion = 'v1', toVersion = 'v2') {
    const result = await this.qaClient.callTool({
      name: 'detect_sow_scope_changes',
      arguments: { clientId, fromVersion, toVersion },
    })
    return readJson<ScopeDiffReport>(result)
  }

  async createOrUpdateTicket(params: {
    clientId: string
    projectKey: string
    key?: string
    type?: 'Story' | 'Task'
    summary: string
    description: string
    storyPoints: number
    status?: 'To Do' | 'In Progress' | 'Done'
    sprintName?: string
  }) {
    const result = await this.ticketClient.callTool({
      name: 'create_or_update_ticket',
      arguments: params,
    })
    return readJson<BoardTicketResult>(result)
  }

  async getSprintStatus(clientId: string, projectKey: string, sprintName = 'Sprint 1') {
    const result = await this.ticketClient.callTool({
      name: 'get_sprint_status',
      arguments: { clientId, projectKey, sprintName },
    })
    return readJson<SprintStatus>(result)
  }

  async close() {
    await Promise.all([this.qaClient.close(), this.ticketClient.close()])
  }
}

let pending: Promise<ScopeMcpClient> | undefined

export function mcpClient(): Promise<ScopeMcpClient> {
  if (!pending) {
    const client = new ScopeMcpClient()
    pending = client.connect().then(() => client).catch((error) => {
      pending = undefined
      throw error
    })
  }
  return pending
}

function transport(script: string) {
  return new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', script],
    cwd: root,
    stderr: 'inherit',
  })
}

function readJson<T>(result: unknown): T {
  if (!result || typeof result !== 'object') throw new Error('The MCP tool returned no text.')
  const record = result as { isError?: boolean; content?: unknown }
  if (record.isError) throw new Error(textOf(record.content) ?? 'The MCP tool failed.')
  const text = textOf(record.content)
  if (!text) throw new Error('The MCP tool returned no text.')
  return JSON.parse(text) as T
}

function textOf(content: unknown): string | undefined {
  if (!Array.isArray(content)) return undefined
  const block = content.find((item) => item && typeof item === 'object' && (item as { type?: string }).type === 'text') as
    | { text?: string }
    | undefined
  return block?.text
}
