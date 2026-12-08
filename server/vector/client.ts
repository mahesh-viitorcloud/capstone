import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { RagChunk } from '../rag.ts'

export type VectorChunk = RagChunk & { docId: string; uploadedAt: string }

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'store.py')

function python(): string[] {
  const py = spawnSync('py', ['-3', '-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' })
  if (py.status === 0 && py.stdout.trim()) return ['py', '-3']
  return ['python']
}

const command = python()

function run(action: 'index' | 'query', body: unknown): unknown {
  const [program, ...prefix] = command
  const result = spawnSync(program, [...prefix, script, action], {
    input: JSON.stringify(body),
    encoding: 'utf8',
    windowsHide: true,
  })
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || 'Python vector store failed.').trim()
    throw new Error(detail)
  }
  return JSON.parse(result.stdout || '{}')
}

export function indexVectors(projectId: string, clientId: string, chunks: VectorChunk[]): void {
  try {
    run('index', { projectId, clientId, chunks })
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
  }
}

export function askVectors(clientId: string, projectId: string, question: string, limit = 6): { answer: string; hits: VectorChunk[] } {
  try {
    const result = run('query', { clientId, projectId, question, limit }) as { answer?: string; hits?: VectorChunk[] }
    return {
      answer: result.answer || "I don't have that stored in the vector database yet. Tell me and I will store it.",
      hits: Array.isArray(result.hits) ? result.hits : [],
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    return { answer: "I could not read the vector database just now. Try the question again.", hits: [] }
  }
}
