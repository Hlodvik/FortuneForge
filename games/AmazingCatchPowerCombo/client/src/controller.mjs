import { WAGER_OPTIONS, validRequestId, validAccountScope } from '../../shared/contract.mjs';

const clone = value => structuredClone(value);
const pendingKey = scope => `acpc.pending.v1.${scope}`;
const busyPhases = new Set(['loading', 'requesting', 'presenting', 'recovering']);
const description = (error, fallback = 'The game could not continue.') => ({
  message: typeof error?.message === 'string' ? error.message : fallback,
  code: error?.code ?? error?.error ?? 'client-error',
  admitted: typeof error?.admitted === 'boolean' ? error.admitted : null,
});
function clientError(message, code = 'client-error') { return Object.assign(new Error(message), { code }); }
function validIntent(intent, scope) {
  return intent && Object.keys(intent).sort().join(',') === 'accountScope,expectedRevision,requestId,wagerMinor'
    && validAccountScope(intent.accountScope) && intent.accountScope === scope && validRequestId(intent.requestId)
    && WAGER_OPTIONS.includes(intent.wagerMinor) && Number.isSafeInteger(intent.expectedRevision) && intent.expectedRevision >= 0;
}

/** All persisted values are untrusted recovery hints. Only authenticated server
 * replies can advance revisions, balances, awards or feature entitlement. */
export function createController({ api, scene, storage, onChange = () => {}, idFactory = () => globalThis.crypto.randomUUID() }) {
  if (!api?.getGame || !api?.play || !api?.getRound || !scene?.showState || !scene?.presentRound) throw new TypeError('Game API and presentation ports are required');
  const state = { phase: 'loading', session: null, wagerMinor: 100, winMinor: 0, autoRemaining: 0, turbo: false, sound: false, music: true, effects: true, paused: false, error: null, recoveryPending: false };
  let inFlight = false, generation = 0, scheduled = false, presentationFault = false;
  let scope = null, intent = null, outstandingId = null, auto = null;
  const alive = ticket => state.phase !== 'destroyed' && ticket === generation;
  const snapshot = () => clone(state);
  function renderFailure(error) {
    if (state.phase === 'destroyed') return;
    presentationFault = true;
    auto = null; state.autoRemaining = 0; state.phase = 'error';
    state.error = description(error, 'The presentation could not finish. Recover to restore the saved game.');
    state.recoveryPending = Boolean(outstandingId);
    try { onChange(snapshot()); } catch { /* A host UI exception cannot submit another wager. */ }
  }
  function emit() {
    if (state.phase === 'destroyed') { try { onChange(snapshot()); } catch {} return; }
    try {
      const result = scene.setControls?.({ busy: busyPhases.has(state.phase), auto: state.autoRemaining > 0, turbo: state.turbo, sound: state.sound, music: state.music, effects: state.effects, wagerMinor: state.wagerMinor });
      if (result?.then) result.catch(renderFailure);
      onChange(snapshot());
    } catch (error) { renderFailure(error); }
  }
  function stopPaidAuto() { auto = null; state.autoRemaining = 0; }
  function storageRead() {
    try { return storage.getItem(pendingKey(scope)); }
    catch { throw clientError('Saved-request storage is unavailable. Restore storage before continuing.', 'storage-unavailable'); }
  }
  function parseStored(value) {
    if (value === null || value === undefined) return null;
    try { const saved = JSON.parse(value); return validIntent(saved, scope) ? saved : null; } catch { return null; }
  }
  function saveIntent(value) {
    try {
      const raw = JSON.stringify(value); storage.setItem(pendingKey(scope), raw);
      if (storage.getItem(pendingKey(scope)) !== raw) throw new Error('Concurrent saved request');
    } catch { throw clientError('The request could not be saved. No wager was sent; recover before retrying.', 'storage-unavailable'); }
  }
  function clearIntent(requestId, allowInvalid = false) {
    const raw = storageRead(), stored = parseStored(raw);
    // Another tab may have saved another request while this reply was in flight.
    if (stored?.requestId === requestId || allowInvalid && raw !== null && !stored) {
      try { storage.removeItem(pendingKey(scope)); }
      catch { throw clientError('The settled request could not be cleared from storage. Recover before continuing.', 'storage-unavailable'); }
    }
    if (outstandingId === requestId) { intent = null; outstandingId = null; }
    state.recoveryPending = Boolean(outstandingId);
  }
  function bindSession(session) {
    if (!validAccountScope(session?.accountScope)) throw clientError('The account recovery scope could not be verified.', 'invalid-response');
    const firstSession = state.session === null, changedScope = scope !== session.accountScope;
    if (changedScope) {
      stopPaidAuto(); intent = null; outstandingId = null; scope = session.accountScope;
    }
    state.session = clone(session);
    state.wagerMinor = session.feature?.wagerMinor ?? (firstSession || changedScope ? session.wagerMinor : state.wagerMinor);
    state.winMinor = session.lastRound?.winMinor ?? 0;
  }
  function discoverPending() {
    const raw = storageRead(), local = parseStored(raw), serverId = state.session.pendingRequestId;
    const remembered = validIntent(intent, scope) ? intent : null;
    if (serverId) {
      outstandingId = serverId;
      intent = local?.requestId === serverId ? local : remembered?.requestId === serverId ? remembered : null;
    } else if (local || remembered) {
      intent = local ?? remembered; outstandingId = intent.requestId;
    } else {
      intent = null; outstandingId = null;
      // A fresh authenticated session confirms there is no pending server round.
      if (raw !== null && raw !== undefined) clearIntent(null, true);
    }
    state.recoveryPending = Boolean(outstandingId);
  }
  async function showCurrent(ticket) {
    if (presentationFault) return false;
    await scene.showState(clone(state.session));
    if (!alive(ticket) || presentationFault) return false;
    state.phase = 'ready'; state.error = null; emit(); return true;
  }
  async function refresh(ticket, show = true, presentationOptions = {}) {
    const session = await api.getGame();
    if (!alive(ticket) || presentationFault) return false;
    bindSession(session); discoverPending();
    if (show) await scene.showState(clone(state.session), presentationOptions);
    if (!alive(ticket) || presentationFault) return false;
    return true;
  }
  function autoResult(round) {
    if (!auto) return;
    auto.netMinor += round.winMinor - round.debitedMinor;
    if (round.debitedMinor > 0) state.autoRemaining = Math.max(0, state.autoRemaining - 1);
    if (!state.autoRemaining || auto.lossLimitMinor > 0 && -auto.netMinor >= auto.lossLimitMinor
      || auto.winLimitMinor > 0 && auto.netMinor >= auto.winLimitMinor
      || auto.singleWinLimitMinor > 0 && round.winMinor >= auto.singleWinLimitMinor) stopPaidAuto();
  }
  async function acceptRound(round, requestId, ticket, normalRefresh = false) {
    if (!alive(ticket) || presentationFault) return false;
    if (round.requestId !== requestId || round.accountScope !== scope) throw clientError('The recovered round belongs to a different request or account.', 'invalid-response');
    const stalePresentation = round.revision < state.session.revision;
    // Mark confirmation before rendering: a renderer failure is never a new wager.
    clearIntent(requestId);
    autoResult(round);
    if (!stalePresentation) {
      state.session = { ...state.session, revision: round.revision, balanceMinor: round.balanceMinor, wagerMinor: round.wagerMinor, board: clone(round.board), feature: clone(round.featureAfter), lastRound: clone(round), pendingRequestId: null };
      state.wagerMinor = round.wagerMinor; state.winMinor = round.winMinor;
      state.phase = 'presenting'; emit();
      if (state.phase === 'error') return false;
      await scene.presentRound(clone(round));
      if (!alive(ticket) || presentationFault) return false;
    }
    // A historical reply cannot roll back another tab's newer authoritative game.
    if (!await refresh(ticket, true, normalRefresh ? { preserveAudio: !stalePresentation } : {})) return false;
    if (state.recoveryPending) {
      state.phase = 'error'; stopPaidAuto();
      state.error = description(clientError('Another saved request must be recovered before continuing.', 'round-pending'));
    } else { state.phase = 'ready'; state.error = null; }
    emit(); return state.phase === 'ready';
  }
  async function recoverPending(ticket) {
    if (!outstandingId) return showCurrent(ticket);
    const requestId = outstandingId;
    state.phase = 'recovering'; state.recoveryPending = true; emit();
    let round;
    try { round = await api.getRound(requestId); }
    catch (error) {
      if (!alive(ticket)) return false;
      if (error?.status === 404 && (error?.code ?? error?.error) === 'not-found') {
        if (validIntent(intent, scope) && intent.requestId === requestId) {
          saveIntent(intent);
          try { round = await api.play(clone(intent)); }
          catch (rejection) { return failed(rejection, ticket, requestId); }
        } else {
          // A server-only pending ID can never be reconstructed with guessed terms.
          if (!await refresh(ticket, false)) return false;
          if (state.session.pendingRequestId === requestId) throw clientError('The pending request is not yet available. Try recovery again.', 'round-pending');
          clearIntent(requestId); return showCurrent(ticket);
        }
      } else throw error;
    }
    return acceptRound(round, requestId, ticket);
  }
  async function failed(error, ticket, rejectedRequestId = null) {
    if (!alive(ticket)) return false;
    stopPaidAuto();
    const failure = description(error);
    if (error?.admitted === false && outstandingId && rejectedRequestId === outstandingId) {
      try {
        clearIntent(outstandingId);
        if (!await refresh(ticket, true)) return false;
      } catch (refreshError) {
        state.phase = 'error'; state.error = description(refreshError); state.recoveryPending = Boolean(outstandingId); emit(); return false;
      }
    }
    state.phase = 'error'; state.error = failure; state.recoveryPending = Boolean(outstandingId); emit(); return false;
  }
  function schedule() {
    if (scheduled || inFlight || state.phase !== 'ready' || state.paused || state.recoveryPending || !state.session || !(state.session.feature || state.autoRemaining > 0)) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (state.phase === 'ready' && !inFlight && !state.paused && !state.recoveryPending && (state.session?.feature || state.autoRemaining > 0)) {
        void performSpin().catch(renderFailure);
      }
    });
  }
  function unlockAudio() {
    try { const result = scene.unlockAudio?.(); if (result?.then) result.catch(() => {}); } catch {}
  }
  async function performSpin() {
    if (inFlight || state.phase !== 'ready' || state.paused || state.recoveryPending || !state.session) return false;
    const ticket = generation; inFlight = true; let rejectedRequestId = null;
    try {
      const saved = storageRead();
      if (saved !== null && saved !== undefined) {
        intent = parseStored(saved); outstandingId = intent?.requestId ?? null; state.recoveryPending = true;
        throw clientError('A saved request must be recovered before another wager.', 'round-pending');
      }
      intent = { requestId: idFactory(), wagerMinor: state.session.feature?.wagerMinor ?? state.wagerMinor, expectedRevision: state.session.revision, accountScope: scope };
      if (!validIntent(intent, scope)) throw clientError('A valid request identifier could not be created.', 'invalid-request');
      outstandingId = intent.requestId; state.recoveryPending = true;
      saveIntent(intent);
      state.phase = 'requesting'; state.error = null; emit();
      if (state.phase === 'error') return false;
      let round;
      try { round = await api.play(clone(intent)); }
      catch (rejection) { rejectedRequestId = intent.requestId; throw rejection; }
      return await acceptRound(round, intent.requestId, ticket, true);
    } catch (error) { return await failed(error, ticket, rejectedRequestId); }
    finally { inFlight = false; if (alive(ticket)) schedule(); }
  }
  async function restore(initial = false) {
    if (state.phase === 'destroyed' || inFlight) return false;
    const ticket = generation; inFlight = true; stopPaidAuto(); presentationFault = false;
    state.phase = initial ? 'loading' : 'recovering'; state.error = null; emit();
    try {
      if (presentationFault) return false;
      if (!await refresh(ticket, false)) return false;
      if (outstandingId) { await scene.showState(clone(state.session)); if (!alive(ticket)) return false; }
      return await recoverPending(ticket);
    } catch (error) { return await failed(error, ticket); }
    finally { inFlight = false; if (alive(ticket)) schedule(); }
  }
  return Object.freeze({
    initialize: () => restore(true),
    recover: () => restore(false),
    async spin() {
      if (state.phase === 'destroyed') return false;
      unlockAudio();
      if (inFlight || busyPhases.has(state.phase)) { try { await scene.skipPresentation?.(); } catch (error) { renderFailure(error); } return false; }
      return performSpin();
    },
    setWager(wagerMinor) {
      if (state.phase !== 'ready' || state.session?.feature || state.recoveryPending || state.autoRemaining > 0 || !WAGER_OPTIONS.includes(wagerMinor)) return false;
      state.wagerMinor = wagerMinor; emit(); return true;
    },
    setTurbo(value) { if (state.phase === 'destroyed') return false; state.turbo = Boolean(value); emit(); return true; },
    setSound(value) { if (state.phase === 'destroyed') return false; state.sound = Boolean(value); if (state.sound) unlockAudio(); emit(); return true; },
    setMusic(value) { if (state.phase === 'destroyed') return false; state.music = Boolean(value); if (state.music && state.sound) unlockAudio(); emit(); return true; },
    setEffects(value) { if (state.phase === 'destroyed') return false; state.effects = Boolean(value); if (state.effects && state.sound) unlockAudio(); emit(); return true; },
    startAuto(options = {}) {
      if (state.phase !== 'ready' || state.recoveryPending || inFlight || !Number.isInteger(options.count) || options.count < 1 || options.count > 1000) return false;
      const limits = {};
      for (const name of ['lossLimitMinor', 'winLimitMinor', 'singleWinLimitMinor']) {
        const value = options[name] ?? 0;
        if (!Number.isSafeInteger(value) || value < 0) return false;
        limits[name] = value;
      }
      auto = { ...limits, netMinor: 0 }; state.autoRemaining = options.count; state.error = null; unlockAudio(); emit(); schedule(); return true;
    },
    stopAuto() { if (state.phase === 'destroyed') return false; stopPaidAuto(); emit(); return true; },
    setPaused(value) { if (state.phase === 'destroyed') return false; state.paused = Boolean(value); emit(); if (!state.paused) schedule(); return true; },
    destroy() {
      if (state.phase === 'destroyed') return;
      generation++; stopPaidAuto(); state.phase = 'destroyed'; emit();
      // Pending storage deliberately survives a teardown or interrupted request.
    },
    get state() { return snapshot(); },
  });
}
