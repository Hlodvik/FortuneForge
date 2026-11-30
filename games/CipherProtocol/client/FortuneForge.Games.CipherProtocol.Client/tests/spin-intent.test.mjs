import test from 'node:test'
import assert from 'node:assert/strict'
import { createSpinIntentQueue } from '../dist/types/spinIntent.js'

function setup(extra = {}) {
  let now = 0, sequence = 0
  const pending = new Map(), callbacks = [], starts = [], changes = []
  const state = { accountId: 'local-test-a', ready: true, busy: true, blocked: false, error: false, enabled: true, pendingRecovery: false, bonus: false, reducedMotion: false, wagerCents: 500, version: 0, ...extra }
  const queue = createSpinIntentQueue({ read: () => state, changed: value => changes.push(value), start: source => { starts.push({ source, wager: state.wagerCents, version: state.version }); state.busy = true },
    timers: { setTimeout(callback, delay) { const id = ++sequence; pending.set(id, { callback, at: now + delay }); callbacks.push(callback); return id }, clearTimeout(id) { pending.delete(id) } } })
  const advance = ms => { const end = now + ms; for (;;) { const entry = [...pending].sort((a, b) => a[1].at - b[1].at)[0]; if (!entry || entry[1].at > end) break; now = entry[1].at; pending.delete(entry[0]); entry[1].callback() } now = end }
  return { state, queue, starts, changes, advance, callbacks, pending }
}

test('many busy presses latch one intent and admission uses the fresh settled session once', () => {
  const { state, queue, starts, changes, advance } = setup()
  for (let index = 0; index < 40; index++) queue.request()
  assert.deepEqual(changes, [true]); assert.equal(starts.length, 0)
  queue.refresh(); advance(60_000); assert.equal(starts.length, 0)
  state.busy = false; state.version = 1; state.wagerCents = 500
  queue.refresh(); advance(0)
  assert.deepEqual(starts, [{ source: 'queued', wager: 500, version: 1 }])
  assert.equal(queue.pending, false); queue.refresh(); advance(60_000); assert.equal(starts.length, 1)
})

test('manual win holds and bonus notices block the intent until presentation and explicit continuation finish', () => {
  const { state, queue, starts, advance } = setup()
  queue.request(); queue.refresh(); advance(60_000); assert.equal(starts.length, 0)
  state.busy = false; state.blocked = true; queue.refresh(); advance(60_000)
  assert.equal(starts.length, 0); assert.equal(queue.pending, true)
  state.blocked = false; queue.refresh(); advance(0); assert.equal(starts.length, 1)
})

test('queue and bonus continuation share one timer and cannot race into two admissions', () => {
  const { state, queue, starts, advance, callbacks } = setup({ busy: false, bonus: true })
  queue.refresh(); const staleAutomatic = callbacks.at(-1)
  state.busy = true; queue.request(); queue.refresh()
  state.busy = false; state.wagerCents = 200; state.version = 4; queue.refresh(); advance(0)
  staleAutomatic(); advance(5_000)
  assert.deepEqual(starts, [{ source: 'queued', wager: 200, version: 4 }])
  assert.equal(queue.pending, false)
})

test('an explicit idle click supersedes an automatic timer without creating another queued spin', () => {
  const { state, queue, starts, advance, callbacks } = setup({ busy: false, bonus: true })
  queue.refresh(); const stale = callbacks.at(-1)
  queue.request(); stale(); advance(5_000)
  assert.equal(starts.length, 1); assert.equal(starts[0].source, 'manual'); assert.equal(queue.pending, false)
  state.busy = false; queue.refresh(); advance(1_000)
  assert.equal(starts.length, 2); assert.equal(starts[1].source, 'bonus')
})

test('failure clears stale intent and explicit recovery has no implicit cash follow-up', () => {
  const { state, queue, starts, advance } = setup()
  queue.request(); queue.clear(); state.busy = false; state.error = true; state.pendingRecovery = true; state.enabled = false
  queue.refresh(); advance(60_000); assert.equal(starts.length, 0)
  queue.request(); assert.deepEqual(starts.map(start => start.source), ['manual'])
  queue.clear(); state.busy = false; state.error = false; state.pendingRecovery = false; state.enabled = true
  queue.refresh(); advance(60_000); assert.equal(starts.length, 1)
})

test('account change, load, navigation, hidden state and unmount invalidate queued callbacks', () => {
  for (const reason of ['account', 'load', 'navigation', 'hidden', 'unmount']) {
    const { state, queue, starts, advance, callbacks } = setup()
    queue.request(); state.busy = false; queue.refresh(); const stale = callbacks.at(-1)
    if (reason === 'account') { state.accountId = 'local-test-b'; queue.refresh() }
    else { queue.clear(); if (reason === 'load' || reason === 'unmount') state.ready = false; else state.blocked = true }
    stale(); advance(60_000)
    assert.equal(starts.length, 0, reason); assert.equal(queue.pending, false, reason)
  }
})

test('disabled or unauthenticated fresh state cannot drain an intent', () => {
  for (const change of [{ enabled: false }, { ready: false }, { accountId: null }]) {
    const { state, queue, starts, advance } = setup()
    queue.request(); Object.assign(state, change, { busy: false }); queue.refresh(); advance(60_000)
    assert.equal(starts.length, 0)
  }
})

test('an already queued stale callback cannot steal ownership of a newer timer during cleanup', () => {
  const { state, queue, callbacks, pending, starts } = setup({ busy: false, bonus: true })
  queue.refresh(); const stale = callbacks.at(-1)
  queue.refresh(); assert.equal(pending.size, 1)
  stale(); queue.clear()
  assert.equal(pending.size, 0); assert.equal(starts.length, 0)
  state.ready = false
})
