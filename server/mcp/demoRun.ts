import { mcpClient } from './orchestrator.ts'

async function run() {
  const mcp = await mcpClient()
  const qa = await mcp.askProjectScope('viitorcloud', 'Is SSO in scope?', 'it-project')
  console.log('Q&A with citations:', JSON.stringify(qa, null, 2))
  const created = await mcp.createOrUpdateTicket({
    clientId: 'viitorcloud',
    projectKey: 'ITP',
    key: 'ITP-900',
    type: 'Task',
    summary: 'MCP smoke ticket',
    description: 'Created by the ticketing MCP smoke test.',
    storyPoints: 1,
    status: 'To Do',
    sprintName: 'Sprint 1',
  })
  console.log('Created ticket:', created.action, created.ticket.key)
  const updated = await mcp.createOrUpdateTicket({
    clientId: 'viitorcloud',
    projectKey: 'ITP',
    key: created.ticket.key,
    summary: created.ticket.summary,
    description: created.ticket.description,
    storyPoints: 2,
    status: 'In Progress',
    sprintName: 'Sprint 1',
  })
  console.log('Updated ticket:', updated.action, updated.ticket.status, updated.ticket.storyPoints)
  const sprint = await mcp.getSprintStatus('viitorcloud', 'ITP', 'Sprint 1')
  console.log('Sprint:', sprint.sprintName, sprint.totalTickets, 'tickets', sprint.committedPoints, 'points')
  const diff = await mcp.detectSowChanges('viitorcloud', 'v1', 'v2')
  console.log(
    'SOW diff:',
    diff.changes.map((change) => `${change.changeKind} ${change.sectionId}`).join(', '),
  )
  await mcp.close()
  process.exit(0)
}

run().catch((error) => {
  console.error(error)
  process.exit(1)
})
