import {
  createPreparedSlotSpinStore, preparedSlotSpinHeaders, preparedSlotSpinPath,
} from '@fortuneforge/slot-client-core/preparedSpin'
import {
  activeRules, gameId, isOperation, matchesWager, readResult, readState, version, type Operation, type State,
} from './contract.js'

export type Transport = (path: string, init?: RequestInit) => Promise<Response>
const operations = createPreparedSlotSpinStore(gameId)
const offline = 'Connection interrupted. Reconnect to check your spin.'

export function createSession(account: string, transport: Transport) {
  const pending = () => operations.read(account) as Operation | undefined
  async function request(path: string, operation?: Operation) {
    const headers = new Headers(preparedSlotSpinHeaders(account, operation?.operationId))
    const init: RequestInit = { method: 'GET', headers, cache: 'no-store', signal: AbortSignal.timeout(30000) }
    if (operation) {
      const { wagerPoints, useFreeSpin, useSpecialBoost, engineVersion } = operation
      headers.set('Content-Type', 'application/json')
      init.method = 'POST'
      init.body = JSON.stringify({ gameId, wagerPoints, useFreeSpin, useSpecialBoost, engineVersion })
    }
    try {
      return await transport(path, init)
    } catch {
      throw new Error(offline)
    }
  }

  async function load(signal?: AbortSignal) {
    const response = await request('/api/slots/state?gameId=' + gameId)
    if (!response.ok || response.headers.get('X-FortuneForge-Prepared-Spin') !== '1')
      throw new Error('Paid play is unavailable. Check your connection and sign-in.')
    const state = readState(await response.json())
    signal?.throwIfAborted()
    if (state.pendingOperation) operations.remember(account, state.pendingOperation)
    const saved = pending()
    if (saved && !isOperation(saved)) throw new Error('A saved spin needs support before play can continue.')
    return { ...state, pendingOperation: saved }
  }

  async function submit(state: State, wager: number) {
    const cached = pending()
    const saved = state.pendingOperation ?? cached
    if ((saved && !isOperation(saved)) || (cached && saved?.operationId !== cached.operationId))
      throw new Error('Reload to check the saved spin before continuing.')
    const carry = state.freeSpinsRemaining > 0
    const rules = activeRules(state, saved)
    if (!saved && !(carry && state.freeSpinWagerPoints) && !matchesWager(rules, wager)) throw new Error('Select a valid bet.')
    const operation: Operation = saved ?? {
      operationId: crypto.randomUUID(),
      wagerPoints: carry ? (state.freeSpinWagerPoints ?? wager) : wager,
      useFreeSpin: carry, useSpecialBoost: false,
      engineVersion: carry ? undefined : version,
    }
    operations.remember(account, operation)
    const response = await request(preparedSlotSpinPath, operation)
    const value = await response.json().catch(() => null)
    if (!response.ok) {
      if (isOperation(value?.pendingOperation)) operations.remember(account, value.pendingOperation)
      else if (value?.code === 'slot-prepared-start-paused' || value?.code === 'invalid-spin-operation' ||
        (response.status === 409 && (value?.preparedOperationPending === false || [
          'free-spins-required', 'free-spins-unavailable', 'free-spin-wager-locked',
          'ocean-odyssey-legacy-free-spins-changed', 'insufficient-special-points', 'slot-operation-conflict',
        ].includes(value?.code))))
        operations.forget(account, operation.operationId)
      if (value?.code === 'insufficient-slot-credits') throw new Error('Insufficient balance. Lower the bet to continue.')
      if (response.status === 429) throw new Error('Please wait a moment between spins.')
      throw new Error(typeof value?.error === 'string' ? value.error : offline)
    }
    const result = readResult(value, operation, rules)
    // Keep the operation through presentation so a tab reload can recover the same paid result.
    return { result, acknowledge: () => operations.forget(account, operation.operationId) }
  }
  return { load, submit, pending }
}
