import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { initialFrame, Reels } from '../src/Reels.js'
import { Guide } from '../src/Controls.js'
import { createSession, type Transport } from '../src/api.js'
import { activeRules, gameId, lineGroups, lineLabel, readResult, readState, version, type CurrentRules, type Operation, type Rules } from '../src/contract.js'

// Small wire fixtures exercise the presentation boundary, never a playable outcome source.
const legacyRules: Rules = {
  lines: [
    [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2],
    [0, 0, 1, 2, 2], [2, 2, 1, 0, 0], [1, 0, 1, 2, 1], [1, 2, 1, 0, 1], [0, 1, 1, 1, 0],
  ],
  symbols: ['violet', 'blue', 'green', 'orange', 'gold', 'seven', 'crown', 'wild'],
  wild: 'wild', rtp: .9, hitRate: .3, maximumWin: 500, minimumWagerPoints: 2,
  maximumWagerPoints: 2000, wagerIncrementPoints: 2, pointValueInCents: 25,
  pays: {
    blue: [5, 10, 30], green: [5, 10, 30], orange: [5, 10, 30], violet: [5, 10, 30],
    gold: [5, 10, 30], seven: [5, 10, 30], crown: [5, 10, 30],
  },
}
const v3Rules: CurrentRules = {
  ...legacyRules, lines: legacyRules.lines.slice(0, 7),
  minimumWagerPoints: 50, maximumWagerPoints: 50000, wagerIncrementPoints: 50, pointValueInCents: 1,
  symbolPercents: { blue: 20, gold: 48, green: 28, orange: 40, seven: 60, crown: 80, violet: 12 },
  lineMatchCounts: [3, 3, 3, 3, 5, 5, 5], lineMultipliersTenths: [20, 30, 50, 100, 450, 750, 1400],
}
const rules: CurrentRules = {
  ...v3Rules,
  symbols: ['violet', 'blue', 'green', 'gold', 'orange', 'crown', 'supernova', 'wild'],
  symbolPercents: { violet: 12, blue: 20, green: 28, gold: 40, orange: 48, crown: 60, supernova: 100 },
  lines: [...legacyRules.lines, [2, 1, 1, 1, 2], [0, 1, 0, 1, 0], [2, 1, 2, 1, 2], [1, 0, 1, 0, 1]],
  lineMatchCounts: [3, 3, 3, 3, 3, 3, 3, 5, 5, 5, 5, 5, 5, 5],
  lineMultipliersTenths: [5, 10, 15, 20, 30, 35, 45, 50, 100, 150, 250, 500, 750, 950],
}
const state = { slotsCreditsBalance: 100, freeSpinsRemaining: 0, rules, v3Rules, legacyRules, engineVersion: version }
const pending: Operation = {
  operationId: 'already-saved-operation', wagerPoints: 500, useFreeSpin: false, useSpecialBoost: false, engineVersion: version,
}
const grid = [
  ['blue', 'blue', 'crown'], ['orange', 'blue', 'green'], ['orange', 'wild', 'violet'],
  ['crown', 'green', 'gold'], ['gold', 'violet', 'blue'],
]
const step = { grid, held: [], expanded: [2], awardPoints: 50,
  wins: [{ symbol: 'blue', line: 0, count: 3, direction: 'left', awardPoints: 50 }] }
const nextStep = { ...step, grid: grid.map((column, i) => i === 2 ? ['wild', 'wild', 'wild'] : column),
  held: [2], expanded: [] }
const result = { gameId, engineVersion: version, spinId: 'settled', wagerPoints: 500, chargedWagerCents: 500,
  pointValueInCents: 1, slotsCreditsBalance: 100, awardPoints: 100, steps: [step, nextStep] }
const stateHeaders = { 'X-FortuneForge-Prepared-Spin': '1' }

describe('Prismfall client contract', () => {
  it('checks the stake, held columns, line paths and award breakdown', () => {
    expect(readResult(result, pending, rules)).toEqual(result)
    for (const changed of [
      { engineVersion: 'other' }, { chargedWagerCents: 0 }, { wagerPoints: 8 }, { awardPoints: 0 },
      { steps: [step] }, { steps: [step, { ...nextStep, held: [] }] },
      { steps: [{ ...step, expanded: [0] }, nextStep] },
      { steps: [{ ...step, wins: [{ ...step.wins[0], direction: 'right' }] }, nextStep] },
    ]) expect(() => readResult({ ...result, ...changed }, pending, rules)).toThrow()
  })
  it('renders seven labeled paths per group and restores the shorter layouts for earlier games', () => {
    expect(lineGroups(rules).map(([count, indices]) => [count, indices.map(i => lineLabel(rules, i))]))
      .toEqual([[3, ['0.5×', '1×', '1.5×', '2×', '3×', '3.5×', '4.5×']], [5, ['5×', '10×', '15×', '25×', '50×', '75×', '95×']]])
    const render = (rules: Rules) => renderToStaticMarkup(createElement(Reels, { rules, frame: initialFrame }))
    const html = render(activeRules(readState(state)))
    expect(html.match(/aria-label="Payline \d+ · Match 3 · /g)).toHaveLength(7)
    expect(html.match(/aria-label="Payline \d+ · Match 5 · /g)).toHaveLength(7)
    expect(html).toContain('aria-label="Payline 1 · Match 3 · 0.5×"')
    expect(html).toContain('aria-label="Payline 8 · Match 5 · 5×"')
    expect(render(v3Rules).match(/aria-label="Payline \d+/g)).toHaveLength(7)
    expect(render(activeRules(readState({ ...state, freeSpinsRemaining: 1 }))).match(/aria-label="Payline \d+/g)).toHaveLength(10)
  })
  it('shows the highest paying symbol first and keeps the old seven on saved paytables', () => {
    const paytable = (rules: Rules) => renderToStaticMarkup(createElement(Guide, { rules, bet: 5, close() {} }))
    const current = paytable(activeRules(readState(state)))
    const rows = [...current.matchAll(/>([^<>]+)<\/th><td>(\d+)%<\/td>/g)]
    expect(rows.map(([, name, percent]) => [name, Number(percent)])).toEqual([
      ['Supernova', 100], ['Sun', 60], ['Gas giant', 48], ['Citrine', 40],
      ['Emerald', 28], ['Sapphire', 20], ['Amethyst', 12],
    ])
    expect(current).toContain('Supernova</th><td>100%</td><td>R5.00</td>')
    expect(current).not.toContain('Red seven')
    for (const prior of [v3Rules, legacyRules]) {
      expect(paytable(prior)).toContain('Red seven')
      expect(paytable(prior)).not.toContain('Supernova')
    }
  })
  it('accepts a 95× Supernova and rejects cross-version IDs even in non-winning cells', () => {
    const line = 13
    const grid = rules.lines[line].map(row => {
      const column = ['blue', 'violet', 'green']
      column[row] = 'supernova'
      return column
    })
    const win = { ...step.wins[0], line, count: 5, symbol: 'supernova', awardPoints: 47500 }
    const round = { ...result, awardPoints: win.awardPoints,
      steps: [{ grid, held: [], expanded: [], wins: [win], awardPoints: win.awardPoints }] }
    expect(readResult(round, pending, rules).awardPoints).toBe(47500)
    const blank = (symbol: string, engineVersion: string) => ({ ...result, engineVersion, awardPoints: 0,
      steps: [{ grid: [[symbol, 'blue', 'green'], ['crown', 'green', 'gold'], ['violet', 'orange', 'blue'],
        ['blue', 'green', 'gold'], ['violet', 'orange', 'crown']], held: [], expanded: [], wins: [], awardPoints: 0 }] })
    expect(() => readResult(blank('seven', version), pending, rules)).toThrow()
    const saved = { ...pending, engineVersion: 'prismfall-v3' }
    expect(() => readResult(blank('supernova', saved.engineVersion), saved, v3Rules)).toThrow()
    expect(readResult(blank('seven', saved.engineVersion), saved, v3Rules).awardPoints).toBe(0)
  })
  it.each([3, 4, 5])('uses one percentage on Match 3 for %i consecutive symbols', count => {
    const settled = (line: number, awardPoints: number) => {
      const win = { ...step.wins[0], count, line, awardPoints }
      const grid = rules.lines[line].map((row, i) => {
        const column = ['orange', 'violet', 'green']
        column[row] = i < count ? 'blue' : 'supernova'
        return column
      })
      const round = { ...result, awardPoints, steps: [{ grid, held: [], expanded: [], wins: [win], awardPoints }] }
      return readResult(round, pending, rules)
    }
    expect(settled(0, 50).awardPoints).toBe(50)
    expect(settled(6, 450).awardPoints).toBe(450)
    expect(() => settled(1, 50)).toThrow()
    expect(() => settled(0, 51)).toThrow()
    if (count < 5) expect(() => settled(7, 500)).toThrow()
    else {
      expect(settled(7, 500).awardPoints).toBe(500)
      expect(settled(13, 9500).awardPoints).toBe(9500)
    }
  })
  it('accepts the exact three-cent amethyst prize at the minimum fifty-cent stake', () => {
    const operation = { ...pending, wagerPoints: 50 }
    const win = { ...step.wins[0], symbol: 'violet', awardPoints: 3 }
    const grid = Array.from({ length: 5 }, (_, i) => ['orange', i < 3 ? 'violet' : 'supernova', 'green'])
    const minimum = { ...result, chargedWagerCents: 50, wagerPoints: 50, awardPoints: 3,
      steps: [{ grid, held: [], expanded: [], wins: [win], awardPoints: 3 }] }
    expect(readResult(minimum, operation, rules).awardPoints).toBe(3)
  })
  it('refuses malformed or incompatible server rules before taking a bet', () => {
    const replace = <T>(items: T[], index: number, value: T) => items.map((item, i) => i === index ? value : item)
    for (const change of [{ lines: [] }, { symbols: ['a'] }, { symbolPercents: {} },
      { lines: replace(rules.lines, 13, rules.lines[0]) }, { lineMatchCounts: replace(rules.lineMatchCounts, 7, 3) },
      { lineMultipliersTenths: replace(rules.lineMultipliersTenths, 0, 4) },
      { lineMultipliersTenths: replace(rules.lineMultipliersTenths, 7, 55) },
      { lineMultipliersTenths: replace(rules.lineMultipliersTenths, 2, 10) },
      { symbolPercents: { ...rules.symbolPercents, violet: 11 } },
      { symbolPercents: { ...rules.symbolPercents, supernova: 96 } },
      { symbolPercents: { ...rules.symbolPercents, seven: 60 } },
      { symbols: v3Rules.symbols, symbolPercents: v3Rules.symbolPercents },
      { symbols: replace(rules.symbols, 3, 'orange') },
      { lineMultipliersTenths: [20, 30] }, { pointValueInCents: 0 }, { wagerIncrementPoints: 0 }])
      expect(() => readState({ ...state, rules: { ...rules, ...change } })).toThrow()
    expect(() => readState({ ...state, engineVersion: null })).toThrow()
    expect(() => readState({ ...state, v3Rules: rules })).toThrow()
    expect(() => readState({ ...state, v3Rules: { ...v3Rules, symbols: rules.symbols, symbolPercents: rules.symbolPercents } })).toThrow()
    expect(() => readState({ ...state, rules: v3Rules })).toThrow()
  })
  it('keeps the original ID through a lost reply and a rate limited retry until acknowledged', async () => {
    const posts: RequestInit[] = []
    const transport: Transport = async (path, init) => {
      if (init?.method === 'GET') return Response.json(state, { headers: stateHeaders })
      expect(path).toBe('/api/slots/prepared-spins')
      posts.push(init!)
      if (posts.length === 1) throw new Error('Dropped')
      if (posts.length === 2) return Response.json({}, { status: 429 })
      return Response.json(result)
    }
    const api = createSession('lost-response', transport)
    await expect(api.submit(await api.load(), 500)).rejects.toThrow()
    await expect(api.submit(await api.load(), 1000)).rejects.toThrow()
    const resumed = createSession('lost-response', transport)
    const receipt = await resumed.submit(await resumed.load(), 1000)
    expect(receipt.result).toEqual(result)
    const ids = posts.map(p => new Headers(p.headers).get('Idempotency-Key'))
    expect(new Set(ids).size).toBe(1)
    expect(ids[0]).toBe(resumed.pending()?.operationId)
    expect(new Set(posts.map(p => p.body)).size).toBe(1)
    receipt.acknowledge()
    expect(resumed.pending()).toBeUndefined()
  })
  it('validates a saved v3 spin against its seven original paths even after a lost reply', async () => {
    const prior = { ...pending, engineVersion: 'prismfall-v3' }
    const historical = { ...result, engineVersion: prior.engineVersion, awardPoints: 400,
      steps: result.steps.map(s => ({ ...s, awardPoints: 200, wins: [{ ...s.wins[0], awardPoints: 200 }] })) }
    let offerPending = true
    const transport: Transport = async (_, init) => {
      if (init?.method === 'GET') return Response.json({ ...state, pendingOperation: offerPending ? prior : null }, { headers: stateHeaders })
      expect(JSON.parse(String(init?.body)).engineVersion).toBe(prior.engineVersion)
      expect(new Headers(init?.headers).get('Idempotency-Key')).toBe(prior.operationId)
      return Response.json(historical)
    }
    const api = createSession('v3-recovery', transport)
    expect(activeRules(await api.load())).toEqual(v3Rules)
    offerPending = false
    const retry = createSession('v3-recovery', transport)
    const saved = await retry.load()
    expect(activeRules(saved)).toEqual(v3Rules)
    expect(() => readResult(historical, prior, rules)).toThrow()
    const receipt = await retry.submit(saved, 1000)
    expect(receipt.result).toEqual(historical)
    receipt.acknowledge()
    expect(activeRules(await retry.load())).toEqual(rules)
  })
  it.each(['prismfall-v1', 'prismfall-v2'])('recovers %s in its original units and rules', async engineVersion => {
    const prior = { ...pending, wagerPoints: 4, engineVersion }
    const historical = { ...result, engineVersion, wagerPoints: 4, pointValueInCents: 25, chargedWagerCents: 100,
      awardPoints: 4, steps: result.steps.map(s => ({ ...s, awardPoints: 2, wins: [{ ...s.wins[0], line: 9, awardPoints: 2 }] })) }
    expect(() => readState({ ...state, engineVersion: prior.engineVersion })).toThrow()
    expect(() => readResult(historical, pending, rules)).toThrow()
    const api = createSession(engineVersion + '-recovery', async (_, init) => {
      expect(JSON.parse(String(init?.body)).engineVersion).toBe(prior.engineVersion)
      return Response.json(historical)
    })
    const receipt = await api.submit(readState({ ...state, pendingOperation: prior }), 20)
    expect(receipt.result).toEqual(historical)
    receipt.acknowledge()
  })
  it('uses the state operation even when the local cache is empty', async () => {
    const api = createSession('empty-cache', async (_, init) => {
      expect(new Headers(init?.headers).get('Idempotency-Key')).toBe(pending.operationId)
      return Response.json(result)
    })
    const receipt = await api.submit({ ...state, pendingOperation: pending }, 2)
    receipt.acknowledge()
  })
  it('does not keep a definitively rejected request', async () => {
    const api = createSession('rejected', async () => Response.json({ code: 'free-spins-required' }, { status: 409 }))
    await expect(api.submit(state, 500)).rejects.toThrow()
    expect(api.pending()).toBeUndefined()
  })
  it('ignores an abandoned state response before caching any pending operation', async () => {
    const api = createSession('stale', async () => Response.json({ ...state, pendingOperation: pending }, { headers: stateHeaders }))
    await expect(api.load(AbortSignal.abort())).rejects.toThrow()
    expect(api.pending()).toBeUndefined()
  })
  it.each([null, 3])('recovers an earned legacy round with saved wager %s', async saved => {
    const api = createSession('legacy-' + saved, async (_, init) => {
      const request = JSON.parse(String(init?.body))
      expect(request.engineVersion).toBeUndefined()
      expect(request.useFreeSpin).toBe(true)
      expect(request.wagerPoints).toBe(saved ?? 4)
      return Response.json({ gameId, spinId: 'historical', wagerPoints: saved ?? 4, pointValueInCents: 25,
        slotsCreditsBalance: 101, isFreeSpin: true, payout: { totalPoints: 4 }, reels: [['2']] })
    })
    const legacy = readState({ ...state, freeSpinsRemaining: 1, freeSpinWagerPoints: saved })
    const receipt = await api.submit(legacy, 4)
    expect(receipt.result.awardPoints).toBe(4)
    receipt.acknowledge()
  })
})
