import { randomUUID } from 'node:crypto';
import { BETS, CONTRACT_VERSION, GAME_ID, validOperationId, validateFeature, validateRound, validateSession } from '../shared/contract.mjs';
import { initialBoard, MODEL_VERSION, PAYTABLE, resolveSpin } from './engine.mjs';

export class GameError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; this.admitted = false; }
}
const failure = (status, code, message) => { throw new GameError(status, code, message); };
const keyOf = (accountId, operationId) => `${accountId}:${operationId}`;

/** Isolated local test-funds adapter. It cannot access any real account or money. */
export class LocalTestWallet {
  constructor(initialBalanceCents = 100000) {
    if (!Number.isSafeInteger(initialBalanceCents) || initialBalanceCents < 0) throw new Error('Invalid initial test funds.');
    this.initialBalanceCents = initialBalanceCents;
  }
  createAccount(accountId) {
    return { accountId, balanceCents: this.initialBalanceCents, sequence: 0, lastWinCents: 0, board: initialBoard(), feature: null,
      pendingOperationId: null, modelVersion: MODEL_VERSION };
  }
  balance(document, accountId) { return document.accounts[accountId].balanceCents; }
  settle(document, terms) {
    const { accountId, roundId, debitCents, winCents } = terms;
    const prior = document.walletReceipts[roundId];
    if (prior) {
      if (prior.accountId !== accountId || prior.debitCents !== debitCents || prior.winCents !== winCents)
        failure(409, 'wallet-conflict', 'The frozen settlement terms changed.');
      return prior;
    }
    const account = document.accounts[accountId];
    if (account.balanceCents < debitCents) failure(409, 'insufficient-funds', 'There are insufficient local test funds for this wager.');
    const balanceCents = account.balanceCents - debitCents + winCents;
    if (!Number.isSafeInteger(balanceCents) || balanceCents < 0) throw new Error('Invalid wallet result.');
    const receipt = { ...terms, balanceBeforeCents: account.balanceCents, balanceCents, settledAt: new Date().toISOString() };
    account.balanceCents = balanceCents;
    document.walletReceipts[roundId] = receipt;
    return receipt;
  }
}

/**
 * A round is durably prepared before settlement. Retries settle that frozen round
 * with the same wallet key, then return the original immutable receipt.
 * Wallet ports must implement idempotent settle(document, terms) by roundId.
 */
export class RoundService {
  constructor({ store, wallet = new LocalTestWallet(), randomInt } = {}) {
    if (!store) throw new Error('A round store is required.');
    this.store = store; this.wallet = wallet; this.randomInt = randomInt;
  }

  #account(document, accountId) {
    if (typeof accountId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(accountId)) throw new Error('Invalid authenticated account.');
    if (!Object.hasOwn(document.accounts, accountId)) document.accounts[accountId] = this.wallet.createAccount(accountId);
    const account = document.accounts[accountId];
    if (account.modelVersion !== MODEL_VERSION) failure(503, 'math-version-unavailable', 'This saved game requires its original math version.');
    if (account.lastWinCents === undefined) {
      const historical = Object.values(document.operations).find(operation => operation.status === 'settled'
        && operation.reply?.accountId === accountId && operation.reply.sequence === account.sequence);
      account.lastWinCents = historical?.reply.winCents ?? 0;
    }
    validateFeature(account.feature);
    return account;
  }

  #session(account) {
    return validateSession({ contractVersion: CONTRACT_VERSION, gameId: GAME_ID, accountId: account.accountId,
      currency: 'USD', balanceCents: account.balanceCents, sequence: account.sequence, board: account.board,
      lastWinCents: account.lastWinCents ?? 0,
      feature: account.feature, bets: [...BETS], paytable: PAYTABLE, mathModel: MODEL_VERSION, rtp: null,
      walletMode: 'isolated-local-test-funds', pendingOperationId: account.pendingOperationId });
  }

  session(accountId) { return this.store.transaction(document => this.#session(this.#account(document, accountId))); }

  operation(accountId, operationId) {
    if (!validOperationId(operationId)) failure(400, 'invalid-operation', 'Include a valid operation ID.');
    return this.store.transaction(document => {
      this.#account(document, accountId);
      const operation = document.operations[keyOf(accountId, operationId)];
      if (!operation) failure(404, 'not-found', 'This account has no operation with that ID.');
      return operation.status === 'settled' ? operation.reply : { status: 'pending', operationId,
        expectedSequence: operation.request.expectedSequence, wagerCents: operation.request.wagerCents };
    });
  }

  async spin(accountId, request) {
    if (!request || typeof request !== 'object' || Array.isArray(request)
      || Object.keys(request).some(key => !['operationId', 'wagerCents', 'expectedSequence'].includes(key))
      || !validOperationId(request.operationId) || !BETS.includes(request.wagerCents)
      || !Number.isSafeInteger(request.expectedSequence) || request.expectedSequence < 0) {
      const error = new GameError(400, 'invalid-round', 'Include an operation ID, legal wager and expected sequence.');
      if (validOperationId(request?.operationId)) error.admitted = await this.store.transaction(document =>
        Object.hasOwn(document.operations, keyOf(accountId, request.operationId)));
      throw error;
    }
    const normalized = { operationId: request.operationId, wagerCents: request.wagerCents, expectedSequence: request.expectedSequence };
    const key = keyOf(accountId, normalized.operationId);
    const prepared = await this.store.transaction(async document => {
      const account = this.#account(document, accountId);
      const prior = document.operations[key];
      if (prior) {
        if (JSON.stringify(prior.request) !== JSON.stringify(normalized)) {
          const error = new GameError(409, 'operation-conflict', 'This operation ID belongs to different wager terms.');
          error.admitted = true; throw error;
        }
        return prior;
      }
      if (account.pendingOperationId) failure(409, 'pending-operation', `Resume pending operation ${account.pendingOperationId} before another wager.`);
      if (account.sequence !== normalized.expectedSequence) failure(409, 'stale-sequence', 'The game state changed. Refresh before submitting another wager.');
      if (account.feature && account.feature.wagerCents !== normalized.wagerCents)
        failure(409, 'feature-wager-locked', 'Complete the current feature at its original wager.');
      const debitCents = account.feature ? 0 : normalized.wagerCents;
      if (await this.wallet.balance(document, accountId) < debitCents)
        failure(409, 'insufficient-funds', 'There are insufficient local test funds for this wager.');
      const outcome = resolveSpin(account.feature, normalized.wagerCents, this.randomInt);
      const operation = { request: normalized, roundId: randomUUID(), status: 'prepared', modelVersion: MODEL_VERSION,
        preparedAt: new Date().toISOString(), outcome };
      document.operations[key] = operation;
      account.pendingOperationId = normalized.operationId;
      return operation;
    });
    if (prepared.status === 'settled') return prepared.reply;
    try { return await this.store.transaction(async document => {
      const account = this.#account(document, accountId);
      const operation = document.operations[key];
      if (!operation || operation.roundId !== prepared.roundId || operation.modelVersion !== MODEL_VERSION)
        throw new Error('The prepared round could not be verified.');
      if (operation.status === 'settled') return operation.reply;
      if (account.sequence !== normalized.expectedSequence || account.pendingOperationId !== normalized.operationId)
        failure(409, 'operation-conflict', 'The prepared round does not match persisted progression.');
      const { outcome } = operation;
      const receipt = await this.wallet.settle(document, { accountId, roundId: operation.roundId,
        debitCents: outcome.debitCents, winCents: outcome.winCents });
      account.balanceCents = receipt.balanceCents;
      account.lastWinCents = outcome.winCents;
      account.board = outcome.board; account.feature = outcome.feature;
      account.sequence += 1; account.pendingOperationId = null;
      const reply = { ...this.#session(account), ...outcome, balanceCents: receipt.balanceCents,
        operationId: normalized.operationId, roundId: operation.roundId };
      validateRound(reply, normalized.operationId, normalized.expectedSequence);
      operation.status = 'settled'; operation.reply = reply;
      return reply;
    }); } catch (error) { error.admitted = true; throw error; }
  }
}
