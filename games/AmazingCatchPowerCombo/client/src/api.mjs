import { validateRound, validateSession, validRequestId } from '../../shared/contract.mjs';

export class GameApiError extends Error {
  constructor(message, { status = 0, code = 'network-error', admitted = null, requestId = null } = {}) {
    super(message);
    this.name = 'GameApiError';
    Object.assign(this, { status, code, admitted, requestId });
  }
}

/** Transport is an authenticated host port; game request and response semantics stay here. */
export function createGameApi(transport, { basePath = '/api', timeoutMs = 15000 } = {}) {
  if (typeof transport !== 'function') throw new TypeError('An authenticated transport is required.');
  async function request(path, init, validate) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    let value;
    try {
      response = await transport(`${basePath}${path}`, { ...init, signal: controller.signal });
      value = await response.json();
    } catch (cause) {
      throw new GameApiError(cause?.name === 'AbortError'
        ? 'The request timed out. Recover the round before placing another wager.'
        : 'The connection was interrupted. Recover the round before continuing.');
    } finally { clearTimeout(timeout); }
    if (!response.ok) {
      const admitted = typeof value?.admitted === 'boolean' ? value.admitted : null;
      throw new GameApiError(typeof value?.message === 'string' ? value.message : 'The request could not be completed.', {
        status: response.status, code: typeof value?.error === 'string' ? value.error : 'invalid-error',
        admitted, requestId: validRequestId(value?.requestId) ? value.requestId : null,
      });
    }
    try { return validate(value); }
    catch { throw new GameApiError('The server response could not be verified. Recover the round before continuing.', {
      status: response.status, code: 'invalid-response', admitted: null,
    }); }
  }
  return Object.freeze({
    getGame: () => request('/game', { method: 'GET' }, validateSession),
    play: intent => {
      if (!validRequestId(intent?.requestId)) throw new TypeError('Invalid request identifier.');
      return request('/rounds', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(intent),
      }, value => {
        validateRound(value);
        if (value.requestId !== intent.requestId || value.accountScope !== intent.accountScope
          || value.previousRevision !== intent.expectedRevision || value.wagerMinor !== intent.wagerMinor)
          throw new TypeError('The round differs from the admitted intent.');
        return value;
      });
    },
    getRound: requestId => {
      if (!validRequestId(requestId)) throw new TypeError('Invalid request identifier.');
      return request(`/rounds/${encodeURIComponent(requestId)}`, { method: 'GET' }, value => {
        validateRound(value);
        if (value.requestId !== requestId) throw new TypeError('A different historical round was returned.');
        return value;
      });
    },
  });
}
