/**
 * Board credentials live only in this server module (or the environment).
 * Nothing in this file is imported by the React app, and API responses never include the token.
 */
const BOARD_TOKENS: Record<string, string> = {
  viitorcloud: process.env.VIITORCLOUD_BOARD_TOKEN ?? 'server-only-viitorcloud-board-token',
}

export function boardCredential(clientId: string): { ok: true } | { ok: false; message: string } {
  const token = BOARD_TOKENS[clientId]
  if (!token) {
    return { ok: false, message: 'This client has no board credential configured on the server.' }
  }
  return { ok: true }
}
