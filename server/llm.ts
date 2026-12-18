export type LlmPassage = {
  docName: string
  section: string
  content: string
}

const API = 'https://api.cursor.com'
const MODEL = 'composer-2.5'

export function cursorApiKey(): string {
  return process.env.CURSOR_API_KEY?.trim() ?? ''
}

function basicAuth(apiKey: string): string {
  return `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`
}

function errorMessage(body: unknown, status: number): string {
  if (body && typeof body === 'object') {
    const record = body as { message?: unknown; error?: { message?: unknown } | string }
    if (typeof record.message === 'string' && record.message.trim()) return record.message.trim()
    if (typeof record.error === 'string' && record.error.trim()) return record.error.trim()
    if (record.error && typeof record.error === 'object' && typeof record.error.message === 'string' && record.error.message.trim()) {
      return record.error.message.trim()
    }
  }
  return `Cursor returned ${status}.`
}

async function cursorFetch(apiKey: string, path: string, init?: RequestInit): Promise<unknown> {
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    ...(init?.headers ?? {}),
  }
  let response = await fetch(`${API}${path}`, { ...init, headers })
  if (response.status === 401 || response.status === 403) {
    response = await fetch(`${API}${path}`, {
      ...init,
      headers: { ...headers, Authorization: basicAuth(apiKey) },
    })
  }
  const body = (await response.json().catch(() => ({}))) as unknown
  if (!response.ok) {
    const detail = errorMessage(body, response.status)
    if (detail === 'Invalid Service Token') {
      throw new Error('Cursor rejected this API key. Create a new key, copy the full secret when it is shown, and replace CURSOR_API_KEY in .env.')
    }
    throw new Error(detail)
  }
  return body
}

export async function answerWithCursor(question: string, passages: LlmPassage[]): Promise<string> {
  const apiKey = cursorApiKey()
  if (!apiKey) {
    return 'The chat uses a Cursor API key. Add CURSOR_API_KEY to the .env file and start the API again. Create the key at https://cursor.com/dashboard/integrations.'
  }
  const context = passages.length
    ? passages.map((passage, index) => `[${index + 1}] ${passage.docName} — ${passage.section}\n${passage.content}`).join('\n\n')
    : 'No passages were retrieved from the vector database.'
  const prompt = [
    'You are the ViitorCloud project assistant.',
    'Answer only from the stored requirement passages.',
    'If they do not contain the answer, say you do not have that stored in the vector database yet.',
    'Keep the reply short, name the source file when you use it, and do not invent scope, hours, or tickets.',
    'Do not change files. Reply with the answer text only.',
    '',
    `Stored passages:\n${context}`,
    '',
    `User: ${question}`,
  ].join('\n')
  const created = (await cursorFetch(apiKey, '/v1/agents', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Meridian answer',
      prompt: { text: prompt },
      model: { id: MODEL },
      repos: [],
    }),
  })) as { agent?: { id?: string }; run?: { id?: string } }
  const agentId = created.agent?.id
  const runId = created.run?.id
  if (!agentId || !runId) throw new Error('Cursor did not start an answer.')
  const deadline = Date.now() + 120_000
  try {
    while (Date.now() < deadline) {
      const run = (await cursorFetch(apiKey, `/v1/agents/${agentId}/runs/${runId}`)) as {
        status?: string
        result?: string
      }
      const status = run.status ?? ''
      if (status === 'FINISHED') {
        const text = run.result?.trim()
        if (!text) throw new Error('Cursor returned an empty reply.')
        return text
      }
      if (status === 'ERROR' || status === 'CANCELLED' || status === 'EXPIRED') {
        throw new Error(run.result?.trim() || `Cursor run ${status.toLowerCase()}.`)
      }
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
    throw new Error('Cursor did not finish the answer in time.')
  } finally {
    await cursorFetch(apiKey, `/v1/agents/${agentId}/archive`, { method: 'POST', body: '{}' }).catch(() => undefined)
  }
}
