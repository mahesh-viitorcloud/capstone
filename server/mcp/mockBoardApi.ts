import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export type TicketStatus = 'To Do' | 'In Progress' | 'Done'

export interface MockTicket {
  key: string
  clientId: string
  projectKey: string
  sprintName: string
  type: 'Story' | 'Task'
  summary: string
  description: string
  storyPoints: number
  status: TicketStatus
  updatedAt: string
}

export interface SprintStatus {
  clientId: string
  projectKey: string
  sprintName: string
  state: 'ACTIVE' | 'PLANNING'
  totalTickets: number
  completedTickets: number
  committedPoints: number
  completedPoints: number
  tickets: MockTicket[]
}

type BoardFile = { tickets: MockTicket[]; sequences: Record<string, number> }

const dataFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/board.json')

export class MockBoardApi {
  private tickets = new Map<string, MockTicket>()
  private seqByProject = new Map<string, number>()

  constructor() {
    const stored = readBoard()
    if (stored) {
      for (const ticket of stored.tickets) this.tickets.set(ticket.key, ticket)
      for (const [bucket, value] of Object.entries(stored.sequences)) this.seqByProject.set(bucket, value)
      return
    }
    this.seed({
      key: 'ITP-100',
      clientId: 'viitorcloud',
      projectKey: 'ITP',
      sprintName: 'Sprint 1',
      type: 'Task',
      summary: 'Provision the IT project staging site',
      description: 'Stand up the staging site the client IT team will use for the demo.',
      storyPoints: 3,
      status: 'Done',
      updatedAt: '2026-11-26T09:00:00.000Z',
    })
    this.seqByProject.set('viitorcloud:ITP', 106)
    this.persist()
  }

  private seed(ticket: MockTicket) {
    this.tickets.set(ticket.key, ticket)
  }

  private nextKey(clientId: string, projectKey: string): string {
    const bucket = `${clientId}:${projectKey}`
    const next = (this.seqByProject.get(bucket) ?? 100) + 1
    this.seqByProject.set(bucket, next)
    return `${projectKey}-${next}`
  }

  private reload() {
    const stored = readBoard()
    if (!stored) return
    this.tickets = new Map(stored.tickets.map((ticket) => [ticket.key, ticket]))
    this.seqByProject = new Map(Object.entries(stored.sequences))
  }

  upsertTicket(input: {
    clientId: string
    projectKey: string
    key?: string
    type?: 'Story' | 'Task'
    summary: string
    description: string
    storyPoints: number
    status?: TicketStatus
    sprintName?: string
  }): { action: 'created' | 'updated'; ticket: MockTicket } {
    this.reload()
    if (input.key && this.tickets.has(input.key)) {
      const existing = this.tickets.get(input.key)
      if (!existing) throw new Error(`Ticket ${input.key} was not found.`)
      if (existing.clientId !== input.clientId) {
        throw new Error(`Ticket ${input.key} does not belong to ${input.clientId}`)
      }
      const updated: MockTicket = {
        ...existing,
        type: input.type ?? existing.type,
        summary: input.summary,
        description: input.description,
        storyPoints: input.storyPoints,
        status: input.status ?? existing.status,
        sprintName: input.sprintName ?? existing.sprintName,
        updatedAt: new Date().toISOString(),
      }
      this.tickets.set(updated.key, updated)
      this.persist()
      return { action: 'updated', ticket: updated }
    }

    const key = input.key ?? this.nextKey(input.clientId, input.projectKey)
    const created: MockTicket = {
      key,
      clientId: input.clientId,
      projectKey: input.projectKey,
      sprintName: input.sprintName ?? 'Sprint 1',
      type: input.type ?? 'Story',
      summary: input.summary,
      description: input.description,
      storyPoints: input.storyPoints,
      status: input.status ?? 'To Do',
      updatedAt: new Date().toISOString(),
    }
    this.tickets.set(key, created)
    const bucket = `${input.clientId}:${input.projectKey}`
    const numeric = Number(key.split('-').at(-1))
    if (Number.isFinite(numeric)) {
      this.seqByProject.set(bucket, Math.max(this.seqByProject.get(bucket) ?? 100, numeric))
    }
    this.persist()
    return { action: 'created', ticket: created }
  }

  getSprintStatus(clientId: string, projectKey: string, sprintName = 'Sprint 1'): SprintStatus {
    this.reload()
    const tickets = Array.from(this.tickets.values()).filter(
      (ticket) => ticket.clientId === clientId && ticket.projectKey === projectKey && ticket.sprintName === sprintName,
    )
    const completed = tickets.filter((ticket) => ticket.status === 'Done')
    return {
      clientId,
      projectKey,
      sprintName,
      state: 'ACTIVE',
      totalTickets: tickets.length,
      completedTickets: completed.length,
      committedPoints: tickets.reduce((sum, ticket) => sum + ticket.storyPoints, 0),
      completedPoints: completed.reduce((sum, ticket) => sum + ticket.storyPoints, 0),
      tickets,
    }
  }

  private persist() {
    const file: BoardFile = {
      tickets: Array.from(this.tickets.values()),
      sequences: Object.fromEntries(this.seqByProject),
    }
    mkdirSync(path.dirname(dataFile), { recursive: true })
    writeFileSync(dataFile, JSON.stringify(file, null, 2))
  }
}

function readBoard(): BoardFile | undefined {
  try {
    const parsed = JSON.parse(readFileSync(dataFile, 'utf8')) as BoardFile
    if (!Array.isArray(parsed.tickets)) return undefined
    return parsed
  } catch {
    return undefined
  }
}
