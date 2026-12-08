import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

// Automated presentation fixtures only: no controller hook, game engine,
// authentication, requests, hydration or interactive outcome controls.
test('rare cabinet text and credited endpoints render through the actual package components', async () => {
  const packageRoot = new URL('../', import.meta.url)
  const server = await createServer({ configFile: false, root: fileURLToPath(packageRoot), server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { CipherProtocolView } = await server.ssrLoadModule('/src/CipherProtocolView.tsx')
    const { WinPresentation } = await server.ssrLoadModule('/src/CabinetWinPresentation.tsx')
    const { TotalWinPresentation } = await server.ssrLoadModule('/src/TotalWinPresentation.tsx')
    const { buildCabinetWinPlan } = await server.ssrLoadModule('/src/winPresentation.ts')
    const { eventPresentationPlan } = await server.ssrLoadModule('/src/effects/eventPresentation.ts')
    const { EFFECT_ATLASES } = await server.ssrLoadModule('/src/effects/atlasRegistry.ts')
    const { formatMoneyCents: money } = await server.ssrLoadModule('/src/formatMoney.ts')
    const board = Array.from({ length: 5 }, () => ['TEN', 'RADIO', 'GRENADE', 'DEVICE'])
    const positions = [{ reel: 0, row: 0 }, { reel: 1, row: 0 }, { reel: 2, row: 0 }]
    const event = (amountCents, type = 'win-evaluated') => ({ sequence: 1, type, amountCents, positions, beforeBoard: board, afterBoard: board,
      reelMultipliers: [1, 1, 1, 1, 1], intelStacks: [], drops: [], refillPositions: [], copyEdges: [] })
    const noop = () => {}
    const ordinaryEvent = event(135)
    const ordinaryWays = [{ symbol: 'TEN', reels: 3, ways: 8, rate: 999, amountCents: 100, positions },
      { symbol: 'RADIO', reels: 3, ways: 2, rate: 999, amountCents: 35, positions }]
    const controller = (current, reducedMotion, winningWays = []) => ({
      frame: current ? { event: current, committed: true, plan: eventPresentationPlan(current, EFFECT_ATLASES, { wagerCents: 100, winningWays, maxPending: current.type === 'max-win' }) } : null,
      outcome: current ? { spinId: `static-${current.type}-${current.amountCents}`, wagerCents: 100, events: [current], winningWays } : null,
      board, gadgets: Array.from({ length: 5 }, () => ({ kind: null, charge: 0, elite: false })), multipliers: [1, 1, 1, 1, 1], intelStacks: [],
      reducedMotion, bonusRemaining: null, banned: [], win: current?.type === 'win-evaluated' ? current.amountCents : 0, bonusTotal: 0,
      busy: !!current, requesting: false, session: null, status: 'loading', wager: 100, notice: null, helpOpen: false, pending: null,
      setWager: noop, setHelpOpen: noop, toggleMusicMuted: noop, musicMuted: true, spin: noop, load: noop, pause: noop, continueWin: noop, completeWinCount: noop, dismissNotice: noop, finishNoticeCount: noop,
    })
    const renderView = value => renderToStaticMarkup(createElement(CipherProtocolView, { controller: value }))
    const ordinary = renderView(controller(ordinaryEvent, false, ordinaryWays))
    assert.equal((ordinary.match(/class="cp-way-label"/g) ?? []).length, 2)
    assert.doesNotMatch(ordinary, /class="cp-big-win /)
    assert.ok(ordinary.includes(money(100)) && ordinary.includes(money(35)))

    const epicPlan = buildCabinetWinPlan(event(10_357), { wagerCents: 100 })
    const epicEnd = renderToStaticMarkup(createElement(WinPresentation, { win: epicPlan, reducedMotion: true }))
    assert.match(epicEnd, /EPIC WIN/)
    assert.match(epicEnd, /CONTINUE/)
    assert.ok(epicEnd.includes(money(10_357)))
    const epic = renderView(controller(event(10_357), true))

    const max = renderView(controller(event(1_500_000, 'max-win'), true))
    assert.equal((max.match(/class="cp-big-win cp-big-win--max/g) ?? []).length, 1)
    assert.doesNotMatch(max, /class="cp-total-win/)
    assert.ok(max.includes(money(1_500_000)))

    const totalEnd = renderToStaticMarkup(createElement(TotalWinPresentation, { amountCents: 123_456, reducedMotion: true, onContinue: noop }))
    assert.match(totalEnd, /TOTAL WIN/)
    assert.ok(totalEnd.includes(money(123_456)))
    const totalController = { ...controller(null, true), bonusTotal: 123_456, notice: { kind: 'summary', title: 'Operation complete', detail: 'Static test' } }
    const total = renderView(totalController)
    assert.equal((total.match(/class="cp-modal cp-total-win"/g) ?? []).length, 1)
    assert.doesNotMatch(total, /class="cp-big-win /)

    const cssFiles = ['styles.css', 'CabinetSymbol.css', 'GadgetBay.css', 'WagerControl.css', 'effects/effects.css', 'WinPresentation.css']
    const css = (await Promise.all(cssFiles.map(path => readFile(new URL(`../src/${path}`, import.meta.url), 'utf8')))).join('\n')
    const assetRoot = `http://127.0.0.1:5179/@fs/${fileURLToPath(new URL('../src/assets/', import.meta.url)).replaceAll('\\', '/')}`
    const rewriteAssets = html => html.replace(/\/src\/assets\/([^"'&?\s)]+)(?:\?no-inline)?/g, (_match, path) => `${assetRoot}${path}`)
    const cases = [['Ordinary paid-way labels — no central banner', ordinary], ['Epic manual final amount', epic], ['One Max banner — no second summary', max], ['Total Win final amount', total]]
    const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nightwire static presentation review</title><style>${css}
      html,body{margin:0;background:#071118;color:#e7ece9;font:16px Arial,sans-serif}.review-heading{padding:24px;max-width:1100px;margin:auto}.review-heading h1{font-size:22px}.review-case{max-width:1440px;margin:0 auto 36px;border:1px solid #547577}.review-case>h2{margin:0;padding:16px;font-size:18px;background:#10242d}.review-static{position:relative;overflow:hidden;height:min(800px,70vw)}.review-static *{animation:none!important;transition:none!important}.review-static .cp-way-label{opacity:1;transform:translate(-50%,-50%)}.review-static .cp-way-label:nth-child(2){margin-top:38px}.review-static .cp-modal-scrim{position:absolute;inset:0}.review-static .cipher-protocol{min-height:0}.review-static button{cursor:default}.review-static .cp-effects{opacity:.35}
    </style><body><header class="review-heading"><h1>STATIC AUTOMATED PRESENTATION TEST — no gameplay/account/rounds</h1><p>Actual package components with deterministic test-only display data. All controls are inert. No scripts, hydration, events, game engine or API requests. Animations are frozen for layout inspection; image requests load only the local original-art catalogue.</p></header>${cases.map(([title, markup]) => `<section class="review-case"><h2>${title}</h2><div class="review-static" inert>${rewriteAssets(markup)}</div></section>`).join('')}</body></html>`
    assert.doesNotMatch(html, /<script\b|\sonclick=|\/api\//i)
    assert.match(html, /http:\/\/127\.0\.0\.1:5179\/@fs\//)
    const output = new URL('../../../../../output/cipher-protocol/presentation-review.html', import.meta.url)
    await mkdir(new URL('.', output), { recursive: true })
    await writeFile(output, html)
  } finally { await server.close() }
})
