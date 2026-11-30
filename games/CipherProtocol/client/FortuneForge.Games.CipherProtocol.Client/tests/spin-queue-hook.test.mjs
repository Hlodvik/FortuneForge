import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement, act } from 'react'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'

// Isolated automated transport fixtures only: no live service, wallet, or alternate game UI.
const board = () => Array.from({ length: 5 }, () => ['TEN', 'J', 'Q', 'K'])
const state = version => ({ version, mathModelId: 'cipher-protocol-math-v2', bonus: null })
const session = () => ({ gameId: 'cipher-protocol-v1', mathModelId: 'cipher-protocol-math-v2', enabled: true, allowedWagersCents: [100, 500], selectedWagerCents: 500, balanceCents: 100_000, state: state(0), pendingOperation: null,
  rules: { paytable: [{ symbol: 'TEN', three: .1, four: .3, five: .6 }], maxWinMultiplier: 15_000, bonusStartSpins: [8, 10, 12], maxBonusSpins: 30, chargeSteps: 3 } })
function reply(operation, version, winCents) {
  const positions = winCents ? [{ reel: 0, row: 0 }, { reel: 1, row: 0 }, { reel: 2, row: 0 }] : []
  const event = (sequence, type, extra = {}) => ({ sequence, type, beforeBoard: board(), afterBoard: board(), positions: [], intelStacks: [], drops: [], refillPositions: [], reelMultipliers: [1, 1, 1, 1, 1], ...extra })
  const current = state(version)
  return { ...operation, gameId: 'cipher-protocol-v1', mathModelId: 'cipher-protocol-math-v2', balanceCents: 100_000, state: current,
    outcome: { spinId: `automated-spin-${version}`, gameId: 'cipher-protocol-v1', mathModelId: 'cipher-protocol-math-v2', wagerCents: operation.wagerCents, isBonusSpin: false, board: board(), reelMultipliers: [1, 1, 1, 1, 1], winCents,
      winningWays: winCents ? [{ symbol: 'TEN', reels: 3, ways: 1, rate: winCents / operation.wagerCents, amountCents: winCents, positions }] : [],
      events: [event(0, 'reels-settled'), event(1, 'win-evaluated', { positions, amountCents: winCents })], state: current,
      receipt: { mathModelId: current.mathModelId, priorStateVersion: version - 1, draws: [{ maximumExclusive: 1, value: 0 }] } } }
}

async function mountController(transport, reducedMotion = false) {
  const server = await createServer({ configFile: false, root: fileURLToPath(new URL('..', import.meta.url)), server: { middlewareMode: true, hmr: false }, appType: 'custom' })
  const { useCipherProtocol } = await server.ssrLoadModule('/src/useCipherProtocol.ts')
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://127.0.0.1/automated-test', pretendToBeVisual: true })
  let now = 0, serial = 0, controller, accountId = `automated-queue-${reducedMotion ? 'recovery' : 'wins'}`
  const pending = new Map(), originals = new Map()
  const globals = { window: dom.window, document: dom.window.document, navigator: dom.window.navigator, Element: dom.window.Element,
    sessionStorage: dom.window.sessionStorage, IS_REACT_ACT_ENVIRONMENT: true,
    matchMedia: () => ({ matches: reducedMotion, addEventListener() {}, removeEventListener() {} }),
    performance: { now: () => now },
    setTimeout: (callback, delay = 0, ...args) => { const token = ++serial; pending.set(token, { at: now + Math.max(0, Number(delay)), callback: () => callback(...args) }); return token },
    clearTimeout: token => { pending.delete(token) },
  }
  for (const [key, value] of Object.entries(globals)) { originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key)); Object.defineProperty(globalThis, key, { configurable: true, writable: true, value }) }
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(dom.window.document.getElementById('root'))
  const settle = async callback => { await act(async () => { callback?.(); await new Promise(resolve => setImmediate(resolve)) }) }
  function Harness() { controller = useCipherProtocol({ account: { userId: accountId }, authenticatedFetch: transport }); return null }
  await settle(() => root.render(createElement(Harness)))
  const next = async () => {
    const entry = [...pending].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]
    if (!entry) return false
    now = Math.max(now, entry[1].at); pending.delete(entry[0]); await settle(entry[1].callback); return true
  }
  const until = async predicate => { for (let index = 0; index < 1_000 && !predicate(); index++) { if (!await next()) { await settle(); if (!predicate()) assert.fail('controller reached no scheduled transition') } } assert.ok(predicate(), 'controller reached expected state') }
  const advance = async ms => { const end = now + ms; while ([...pending.values()].some(task => task.at <= end)) await next(); now = end; await settle() }
  return { get c() { return controller }, settle, until, advance, dom, get now() { return now }, switchAccount: async value => { accountId = value; await settle(() => root.render(createElement(Harness))) }, async close() {
    await settle(() => root.unmount())
    for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key] }
    dom.window.close(); await server.close()
  } }
}

test('the real hook queues repeated Spin/Space input through wins and manual hold/fade, then admits once from fresh state', async () => {
  const posts = [], awaiting = []
  let harness
  const transport = async (path, init) => {
    if (path.endsWith('/state')) return Response.json(session())
    const operation = JSON.parse(init.body)
    posts.push({ operation, sessionVersion: harness.c.session.state.version })
    return new Promise(resolve => awaiting.push(resolve))
  }
  harness = await mountController(transport)
  try {
    assert.equal(harness.c.wager, 500)
    await harness.settle(() => { void harness.c.spin() })
    assert.equal(posts.length, 1); assert.equal(harness.c.requesting, true)
    await harness.settle(() => { for (let index = 0; index < 20; index++) void harness.c.spin() })
    assert.equal(harness.c.spinQueued, true); assert.equal(posts.length, 1)
    await harness.settle(() => awaiting.shift()(Response.json(reply(posts[0].operation, 1, 500))))
    await harness.until(() => harness.c.frame?.event.type === 'win-evaluated')
    await harness.settle(() => { for (let index = 0; index < 20; index++) harness.dom.window.dispatchEvent(new harness.dom.window.KeyboardEvent('keydown', { code: 'Space' })) })
    await harness.advance(500)
    assert.equal(posts.length, 1); assert.equal(harness.c.frame.event.type, 'win-evaluated'); assert.ok(!harness.c.frame.countSkipped)
    await harness.until(() => posts.length === 2)
    assert.equal(posts[1].sessionVersion, 1); assert.equal(posts[1].operation.wagerCents, 500)
    assert.notEqual(posts[0].operation.operationId, posts[1].operation.operationId)
    await harness.settle(() => awaiting.shift()(Response.json(reply(posts[1].operation, 2, 50_000))))
    await harness.until(() => harness.c.frame?.event.type === 'win-evaluated')
    await harness.settle(() => { for (let index = 0; index < 20; index++) void harness.c.spin() })
    assert.ok(!harness.c.frame.countSkipped)
    await harness.until(() => harness.c.frame?.waitingForContinue)
    await harness.settle(() => { void harness.c.spin(); harness.dom.window.dispatchEvent(new harness.dom.window.KeyboardEvent('keydown', { code: 'Space' })) })
    await harness.advance(2_000)
    assert.equal(posts.length, 2); assert.equal(harness.c.frame.waitingForContinue, true)
    await harness.settle(() => harness.c.continueWin())
    await harness.advance(400); assert.equal(posts.length, 2, 'queued input cannot bypass the explicit win fade')
    await harness.until(() => posts.length === 3)
    assert.equal(posts[2].sessionVersion, 2); assert.equal(harness.c.spinQueued, false)
    await harness.settle(() => awaiting.shift()(Response.json(reply(posts[2].operation, 3, 0))))
    await harness.until(() => !harness.c.busy); await harness.advance(5_000)
    assert.equal(posts.length, 3, 'repeated inputs did not stack more future rounds')
  } finally { await harness.close() }
})

test('transport failure clears queued intent and real API recovery reuses its operation without a cash follow-up', async () => {
  const posts = [], awaiting = []
  const transport = async (path, init) => {
    if (path.endsWith('/state')) return Response.json(session())
    posts.push(JSON.parse(init.body))
    return new Promise((resolve, reject) => awaiting.push({ resolve, reject }))
  }
  const harness = await mountController(transport, true)
  try {
    await harness.settle(() => { void harness.c.spin(); void harness.c.spin() })
    assert.equal(posts.length, 1); assert.equal(harness.c.spinQueued, true)
    await harness.settle(() => awaiting.shift().reject(new Error('Automated disconnected transport')))
    assert.equal(harness.c.busy, false); assert.equal(harness.c.spinQueued, false); assert.equal(harness.c.pending.operationId, posts[0].operationId)
    await harness.advance(60_000); assert.equal(posts.length, 1)
    await harness.settle(() => { void harness.c.spin(); void harness.c.spin() })
    assert.equal(posts.length, 2); assert.equal(posts[1].operationId, posts[0].operationId)
    await harness.settle(() => awaiting.shift().resolve(Response.json(reply(posts[1], 1, 0))))
    await harness.until(() => !harness.c.busy)
    await harness.advance(60_000)
    assert.equal(posts.length, 2); assert.equal(harness.c.spinQueued, false); assert.equal(harness.c.pending, null)
  } finally { await harness.close() }
})

test('a stale request failure after account change cannot clear the new account queue or presentation', async () => {
  const posts = [], awaiting = []
  const transport = async (path, init) => {
    if (path.endsWith('/state')) return Response.json(session())
    posts.push(JSON.parse(init.body))
    return new Promise((resolve, reject) => awaiting.push({ resolve, reject }))
  }
  const harness = await mountController(transport, true)
  try {
    await harness.settle(() => { void harness.c.spin() })
    await harness.switchAccount('automated-queue-account-b')
    await harness.settle(() => { void harness.c.spin(); void harness.c.spin() })
    assert.equal(posts.length, 2); assert.equal(harness.c.spinQueued, true)
    const currentOperation = harness.c.pending.operationId
    await harness.settle(() => awaiting[0].reject(new Error('Old account request rejected late')))
    assert.equal(harness.c.spinQueued, true); assert.equal(harness.c.busy, true); assert.equal(harness.c.requesting, true)
    assert.equal(harness.c.error, null); assert.equal(harness.c.pending.operationId, currentOperation)
  } finally { await harness.close() }
})

test('a queued spin waits for the authored radio reaction window without depending on audible playback', async () => {
  const posts = [], awaiting = []
  const transport = async (path, init) => {
    if (path.endsWith('/state')) return Response.json(session())
    posts.push(JSON.parse(init.body))
    return new Promise(resolve => awaiting.push(resolve))
  }
  const harness = await mountController(transport)
  try {
    await harness.settle(() => { harness.c.toggleMuted(); void harness.c.spin() })
    await harness.settle(() => awaiting.shift()(Response.json(reply(posts[0], 1, 2_500))))
    await harness.until(() => harness.c.frame?.event.type === 'win-evaluated')
    assert.equal(harness.c.radioReaction.tier, 'excellent'); assert.equal(harness.c.muted, true)
    await harness.settle(() => { void harness.c.spin(); void harness.c.spin() })
    await harness.advance(1_300)
    assert.equal(posts.length, 1, 'the shorter way-label window does not cut off the reaction')
    await harness.until(() => posts.length === 2)
    assert.equal(harness.c.radioReaction, null); assert.equal(harness.c.spinQueued, false)
  } finally { await harness.close() }
})
