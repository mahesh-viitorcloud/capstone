const SESSION_TOKEN = 'demo-pm'

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${SESSION_TOKEN}`,
      ...init?.headers,
    },
  })
  if (response.status === 204) return undefined as T
  const body = (await response.json().catch(() => ({}))) as { message?: string }
  if (!response.ok) {
    throw new ApiError(response.status, body.message ?? 'The request failed.')
  }
  return body as T
}
