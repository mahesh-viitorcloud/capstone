import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { MockBoardApi } from './mockBoardApi.ts'

const boardApi = new MockBoardApi()
const server = new McpServer({ name: 'ticketing-mcp-server', version: '1.0.0' })

server.registerTool(
  'create_or_update_ticket',
  {
    description: 'Create a new ticket or update an existing ticket on the mock Jira board',
    inputSchema: {
      clientId: z.string().min(1),
      projectKey: z.string().min(1),
      key: z.string().optional(),
      type: z.enum(['Story', 'Task']).optional(),
      summary: z.string().min(1),
      description: z.string().min(1),
      storyPoints: z.number().int().min(1).max(21),
      status: z.enum(['To Do', 'In Progress', 'Done']).optional(),
      sprintName: z.string().optional(),
    },
  },
  async (args) => {
    const result = boardApi.upsertTicket(args)
    return { content: [{ type: 'text', text: JSON.stringify(result) }] }
  },
)

server.registerTool(
  'get_sprint_status',
  {
    description: 'Fetch current sprint progress, points, and tickets for a client project',
    inputSchema: {
      clientId: z.string().min(1),
      projectKey: z.string().min(1),
      sprintName: z.string().optional(),
    },
  },
  async ({ clientId, projectKey, sprintName }) => {
    const status = boardApi.getSprintStatus(clientId, projectKey, sprintName)
    return { content: [{ type: 'text', text: JSON.stringify(status) }] }
  },
)

async function main() {
  const transport = new StdioServerTransport()
  await server.connect(transport)
}

main().catch((error) => {
  console.error('Ticketing MCP server error:', error)
  process.exit(1)
})
