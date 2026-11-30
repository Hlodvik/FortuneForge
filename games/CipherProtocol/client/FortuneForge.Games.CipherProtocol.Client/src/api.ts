import { GAME_ID, GAME_TITLE, isOperation, parseSpinReply, parseStateReply, type AuthenticatedFetch, type Operation } from './contracts.js'

const remembered = new Map<string, Operation>()
const storageKey = (account: string) => `fortuneforge:${GAME_ID}:pending:${account}`
export class CipherRequestError extends Error {
  constructor(message: string, readonly code: string, readonly status: number) { super(message); this.name = 'CipherRequestError' }
}
export function createCipherApi(transport: AuthenticatedFetch, accountId: string) {
  const pending = () => {
    const cached = remembered.get(accountId)
    if (cached) return cached
    try { const value: unknown = JSON.parse(sessionStorage.getItem(storageKey(accountId)) ?? 'null'); return isOperation(value) ? value : null } catch { return null }
  }
  const remember = (operation: Operation) => {
    remembered.set(accountId, operation)
    try { sessionStorage.setItem(storageKey(accountId), JSON.stringify(operation)) } catch { /* Retain in memory if storage is unavailable. */ }
  }
  const forget = (operation: Operation) => {
    if (pending()?.operationId !== operation.operationId) return
    remembered.delete(accountId)
    try { sessionStorage.removeItem(storageKey(accountId)) } catch { /* In-memory recovery remains authoritative for this session. */ }
  }
  async function request(path: string, init: RequestInit = {}) {
    const response = await transport(path, { ...init, headers: { 'Content-Type': 'application/json', 'X-FortuneForge-Expected-Account': accountId, ...init.headers } })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const problem = body && typeof body === 'object' ? body as Record<string, unknown> : {}
      if (isOperation(problem.pendingOperation)) remember(problem.pendingOperation)
      throw new CipherRequestError(typeof problem.message === 'string' ? problem.message : `${GAME_TITLE} is unavailable. Your pending spin has been retained.`, typeof problem.code === 'string' ? problem.code : 'service-unavailable', response.status)
    }
    return body
  }
  async function submit(operation: Operation) {
    remember(operation)
    try {
      const reply = parseSpinReply(await request('/api/games/cipher-protocol/spins', {
        method: 'POST', headers: { 'Idempotency-Key': operation.operationId }, body: JSON.stringify(operation),
      }), operation)
      forget(operation)
      return reply
    } catch (error) {
      // These explicit server errors establish that this operation did not admit a payable outcome.
      if (error instanceof CipherRequestError && ['invalid_operation', 'invalid_wager', 'insufficient_funds', 'paid_rounds_disabled', 'bonus_wager_locked'].includes(error.code)) forget(operation)
      throw error
    }
  }
  return {
    pending,
    state: async () => {
      const reply = parseStateReply(await request('/api/games/cipher-protocol/state'))
      if (reply.pendingOperation) remember(reply.pendingOperation)
      return reply
    },
    spin: (wagerCents: number) => submit(pending() ?? { operationId: crypto.randomUUID().replaceAll('-', ''), wagerCents }),
    recover: () => { const operation = pending(); if (!operation) throw new Error('No pending operation is available. Reload the session.'); return submit(operation) },
  }
}
