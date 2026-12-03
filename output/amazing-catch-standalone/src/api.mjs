import { BETS, validOperationId, validateRound, validateSession } from '../shared/contract.mjs';

export class ApiError extends Error {
  constructor(message, status = 0, code = 'network', admitted = undefined) {
    super(message); this.status = status; this.code = code; this.admitted = admitted;
  }
}

export class AmazingCatchApi {
  constructor({ fetchImpl = globalThis.fetch.bind(globalThis), storage = globalThis.localStorage,
    baseUrl = '/api', randomId = () => globalThis.crypto.randomUUID(), timeoutMs = 25000 } = {}) {
    this.fetchImpl = fetchImpl;
    this.storage = storage;
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.randomId = randomId;
    this.timeoutMs = timeoutMs;
    this.session = null;
    this.inFlight = false;
  }

  key() { return `amazing-catch:pending:v1:${this.session.accountId}`; }

  pending() {
    const text = this.storage.getItem(this.key());
    if (text === null) return null;
    let value;
    try { value = JSON.parse(text); } catch { throw new Error('The saved round could not be read. Keep this browser data and reload.'); }
    if (value?.version !== 1 || value.accountId !== this.session.accountId
      || !validOperationId(value.operationId)
      || !Number.isSafeInteger(value.expectedSequence) || value.expectedSequence < 0
      || !BETS.includes(value.wagerCents)) throw new Error('The saved round is invalid. Keep this browser data for recovery.');
    return value;
  }

  async request(path, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...options, credentials: 'same-origin', signal: controller.signal,
        headers: { Accept: 'application/json', ...options.headers },
      });
      let data;
      try { data = await response.json(); } catch { throw new ApiError('The server returned an unreadable reply.', response.status, 'invalid-reply'); }
      if (!response.ok) throw new ApiError(data.message || 'The game request was declined.', response.status,
        data.error || 'request', typeof data.admitted === 'boolean' ? data.admitted : undefined);
      return data;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError('The connection was interrupted. Recover this round before starting another.');
    } finally { clearTimeout(timer); }
  }

  async initialize() {
    this.session = validateSession(await this.request('/session'));
    let saved = this.pending();
    if (!saved && this.session.pendingOperationId) {
      const pendingId = this.session.pendingOperationId;
      if (!validOperationId(pendingId)) throw new Error('The server returned an invalid pending operation.');
      const pending = await this.request(`/operations/${encodeURIComponent(pendingId)}`);
      saved = { version: 1, accountId: this.session.accountId, operationId: pendingId,
        wagerCents: pending.wagerCents,
        expectedSequence: pending.status === 'pending' ? pending.expectedSequence : pending.sequence - 1 };
      this.storage.setItem(this.key(), JSON.stringify(saved));
      saved = this.pending();
    }
    if (!saved) return { session: this.session, recoveredRound: null };
    const recoveredRound = await this.submit(saved);
    return { session: this.session, recoveredRound };
  }

  async submit(saved) {
    if (this.inFlight) throw new Error('A round is already being recovered.');
    this.inFlight = true;
    try {
      let reply;
      try { reply = await this.request(`/operations/${encodeURIComponent(saved.operationId)}`); }
      catch (error) {
        if (!(error instanceof ApiError) || error.status !== 404) throw error;
        reply = null;
      }
      if (reply?.status === 'pending' && (reply.operationId !== saved.operationId
        || reply.expectedSequence !== saved.expectedSequence || reply.wagerCents !== saved.wagerCents))
        throw new Error('The pending round does not match the saved wager.');
      if (reply === null || reply.status === 'pending') {
        reply = await this.request('/rounds', { method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session.csrfToken },
          body: JSON.stringify({ operationId: saved.operationId, wagerCents: saved.wagerCents,
            expectedSequence: saved.expectedSequence }),
        });
      }
      validateRound(reply, saved.operationId, saved.expectedSequence);
      if (reply.accountId !== saved.accountId || reply.wagerCents !== saved.wagerCents)
        throw new Error('The recovered round does not match the saved wager.');
      this.session = { ...reply, csrfToken: this.session.csrfToken };
      this.storage.removeItem(this.key());
      return reply;
    } catch (error) {
      if (error instanceof ApiError && error.admitted === false) this.storage.removeItem(this.key());
      throw error;
    } finally { this.inFlight = false; }
  }

  async spin(wagerCents) {
    if (!this.session) throw new Error('Open the game session first.');
    const pending = this.pending();
    if (pending) return this.submit(pending);
    const saved = { version: 1, accountId: this.session.accountId, operationId: this.randomId(),
      wagerCents, expectedSequence: this.session.sequence };
    // Persist intent before sending it; a lost reply always reuses this exact operation.
    this.storage.setItem(this.key(), JSON.stringify(saved));
    return this.submit(saved);
  }

  async recover() {
    if (!this.session) throw new Error('Open the game session first.');
    const fresh = validateSession(await this.request('/session'));
    if (fresh.accountId !== this.session.accountId) throw new Error('Sign in to the original account to recover this round.');
    this.session = fresh;
    const saved = this.pending();
    if (!saved) throw new Error('There is no saved round to recover.');
    return this.submit(saved);
  }
}
