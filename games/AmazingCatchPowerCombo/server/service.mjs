import { createHash } from 'node:crypto';
import { GAME_ID, SCHEMA_VERSION, MATH_PROFILE_ID, WAGER_OPTIONS, validRequestId, validAccountScope, validateRound, validateSession } from '../shared/contract.mjs';
import { initialBoard, resolveSpin } from './engine.mjs';
import { PAYTABLE, MONEY_PRIZES } from './profile.mjs';

export class GameError extends Error {
  constructor(status, error, message, admitted = false, requestId) {
    super(message); Object.assign(this, { status, error, admitted, requestId });
  }
}
const clone = value => structuredClone(value);
const fail = (status, code, message, admitted = false, requestId) => { throw new GameError(status, code, message, admitted, requestId); };
const safeMoney = value => Number.isSafeInteger(value) && value >= 0;
export const accountScope = accountId => createHash('sha256').update(JSON.stringify([GAME_ID, accountId])).digest('hex');
function identityOf(identity) {
  if (!identity || typeof identity.accountId !== 'string' || !identity.accountId || !/^[A-Z]{3}$/.test(identity.currency ?? '')) fail(401, 'unauthenticated', 'An authenticated account and currency are required');
  return identity;
}
function commandOf(command) {
  if (!command || Object.keys(command).sort().join(',') !== 'accountScope,expectedRevision,requestId,wagerMinor' || !validRequestId(command.requestId) || !validAccountScope(command.accountScope) || !WAGER_OPTIONS.includes(command.wagerMinor) || !Number.isSafeInteger(command.expectedRevision) || command.expectedRevision < 0) fail(400, 'invalid-request', 'A request identifier, account scope, supported wager, and expected revision are required');
  return { requestId: command.requestId, wagerMinor: command.wagerMinor, expectedRevision: command.expectedRevision, accountScope: command.accountScope };
}

/** The host owns account locking, atomic durable writes, authentication and the
 * wallet ledger. This package owns persisted game state and settlement intent. */
export function createGameService({ wallet, store, rng, now = () => new Date().toISOString() }) {
  if (!wallet?.getBalance || !wallet?.settle || !store?.withLock || !store?.read || !store?.write) throw new TypeError('Durable store and idempotent wallet ports are required');
  async function load(accountId, currency) {
    const existing = await store.read(accountId);
    if (!existing) return { schemaVersion: SCHEMA_VERSION, gameId: GAME_ID, mathProfileId: MATH_PROFILE_ID, currency, revision: 0, wagerMinor: 100, feature: null, board: initialBoard(), lastRound: null, pendingRequestId: null, operations: {} };
    const state = clone(existing);
    if (state.schemaVersion !== SCHEMA_VERSION || state.gameId !== GAME_ID || state.mathProfileId !== MATH_PROFILE_ID || state.currency !== currency) fail(409, 'state-version', 'Persisted game state requires its original game model');
    return state;
  }
  async function balance(accountId) {
    const value = await wallet.getBalance(accountId);
    if (!safeMoney(value)) throw new TypeError('Wallet returned an invalid balance');
    return value;
  }
  async function complete(identity, state, operation) {
    if (operation.status === 'complete') return clone(operation.reply);
    if (operation.status === 'rejected') fail(operation.rejection.status, operation.rejection.error, operation.rejection.message);
    let settled;
    try {
      settled = await wallet.settle({ accountId: identity.accountId, operationId: operation.walletOperationId, wagerMinor: operation.draft.debitedMinor, winMinor: operation.draft.winMinor, currency: identity.currency });
    } catch (error) {
      if (error?.code === 'insufficient-funds') {
        operation.status = 'rejected';
        operation.rejection = { status: 402, error: 'insufficient-funds', message: 'Insufficient funds' };
        state.pendingRequestId = null;
        await store.write(identity.accountId, clone(state));
        fail(402, 'insufficient-funds', 'Insufficient funds');
      }
      fail(503, 'settlement-pending', 'The saved round is awaiting wallet settlement; recover this request before another wager', true, operation.command.requestId);
    }
    if (!safeMoney(settled?.balanceMinor)) fail(503, 'settlement-pending', 'The saved round requires wallet confirmation', true, operation.command.requestId);
    const reply = validateRound({ ...clone(operation.draft), balanceMinor: settled.balanceMinor });
    operation.status = 'complete'; operation.reply = clone(reply); operation.completedAt = now();
    state.revision = reply.revision; state.wagerMinor = reply.wagerMinor;
    state.board = clone(reply.board); state.feature = clone(reply.featureAfter);
    state.lastRound = clone(reply); state.pendingRequestId = null;
    try { await store.write(identity.accountId, clone(state)); }
    catch { fail(503, 'settlement-pending', 'Wallet settlement must be recovered using the saved request identifier', true, operation.command.requestId); }
    return clone(reply);
  }
  return Object.freeze({
    async getGame(identity) {
      identityOf(identity);
      return store.withLock(identity.accountId, async () => {
        const state = await load(identity.accountId, identity.currency);
        return validateSession({ schemaVersion: SCHEMA_VERSION, gameId: GAME_ID, mathProfileId: MATH_PROFILE_ID, accountScope: accountScope(identity.accountId), revision: state.revision, currency: identity.currency, balanceMinor: await balance(identity.accountId), wagerMinor: state.wagerMinor, wagerOptions: [...WAGER_OPTIONS], board: clone(state.board), feature: clone(state.feature), lastRound: clone(state.lastRound), pendingRequestId: state.pendingRequestId, paytable: clone(PAYTABLE), moneyPrizes: clone(MONEY_PRIZES), rtp: null });
      });
    },
    async play(identity, input) {
      identityOf(identity); const command = commandOf(input);
      if (command.accountScope !== accountScope(identity.accountId)) fail(403, 'account-mismatch', 'This saved request belongs to another account');
      return store.withLock(identity.accountId, async () => {
        const state = await load(identity.accountId, identity.currency);
        const previous = Object.hasOwn(state.operations, command.requestId) ? state.operations[command.requestId] : null;
        if (previous) {
          if (JSON.stringify(previous.command) !== JSON.stringify(command)) fail(409, 'request-conflict', 'This request identifier belongs to different wager terms');
          return complete(identity, state, previous);
        }
        if (state.pendingRequestId) fail(409, 'round-pending', 'Recover the outstanding request before another round', false, state.pendingRequestId);
        if (command.expectedRevision !== state.revision) fail(409, 'stale-revision', 'Refresh the game before submitting another round');
        if (state.feature && command.wagerMinor !== state.feature.wagerMinor) fail(409, 'wager-locked', 'The triggering wager remains fixed throughout Free Spins');
        if (!state.feature && await balance(identity.accountId) < command.wagerMinor) fail(402, 'insufficient-funds', 'Insufficient funds');
        const outcome = resolveSpin({ wagerMinor: command.wagerMinor, feature: state.feature }, rng);
        const draft = { schemaVersion: SCHEMA_VERSION, gameId: GAME_ID, mathProfileId: MATH_PROFILE_ID, accountScope: command.accountScope, requestId: command.requestId, previousRevision: state.revision, revision: state.revision + 1, ...outcome };
        // Validation is completed before a wallet effect. Balance is filled by settlement.
        validateRound({ ...draft, balanceMinor: 0 });
        const walletOperationId = `${GAME_ID}:${createHash('sha256').update(JSON.stringify([identity.accountId, command.requestId])).digest('hex')}`;
        const operation = { command, walletOperationId, draft, status: 'prepared', createdAt: now() };
        Object.defineProperty(state.operations, command.requestId, { value: operation, enumerable: true, configurable: true, writable: true });
        state.pendingRequestId = command.requestId;
        // Persist the frozen outcome before asking the wallet to execute anything.
        try { await store.write(identity.accountId, clone(state)); }
        catch { fail(503, 'persistence-pending', 'Confirm whether the saved request was admitted before another wager', true, command.requestId); }
        return complete(identity, state, operation);
      });
    },
    async getRound(identity, requestId) {
      identityOf(identity);
      if (!validRequestId(requestId)) fail(400, 'invalid-request', 'Invalid request identifier');
      return store.withLock(identity.accountId, async () => {
        const state = await load(identity.accountId, identity.currency);
        const operation = Object.hasOwn(state.operations, requestId) ? state.operations[requestId] : null;
        if (!operation) fail(404, 'not-found', 'No round has been admitted under this identifier');
        return complete(identity, state, operation);
      });
    },
  });
}
