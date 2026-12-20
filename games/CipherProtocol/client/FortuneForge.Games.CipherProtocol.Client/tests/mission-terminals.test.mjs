import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { act, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'

// Isolated component fixtures only. No game controller, authentication, API,
// wallet, gameplay engine, playable alternative or interactive outcome controls.
const emptyGadget = () => ({ kind: null, charge: 0, elite: false })
const board = () => Array.from({ length: 5 }, () => ['TEN', 'J', 'Q', 'K'])
const event = (type, reel = 2, extra = {}) => ({ sequence: 12, type, reel, gadget: 'DECOY', charge: 3,
  positions: [], beforeBoard: board(), afterBoard: board(), reelMultipliers: [1, 1, 1, 1, 1],
  intelStacks: [], drops: [], refillPositions: [], copyEdges: [], ...extra })

test('mission terminals preserve authoritative charge, activation and recovery presentation', async t => {
  const packageRoot = new URL('../', import.meta.url)
  const server = await createServer({ configFile: false, root: fileURLToPath(packageRoot),
    server: { middlewareMode: true, hmr: false }, appType: 'custom' })
  try {
    const { GadgetBay } = await server.ssrLoadModule('/src/GadgetBay.tsx')
    const { eventPresentationPlan, gadgetsAfterPresentationEvent } = await server.ssrLoadModule('/src/effects/eventPresentation.ts')
    const render = (gadget, frame = null, reel = 2, reducedMotion = true) => renderToStaticMarkup(createElement(GadgetBay,
      { gadget, frame, reel, reducedMotion }))
    const inspect = html => {
      const dom = new JSDOM(html)
      try {
        const root = dom.window.document.querySelector('.cp-bay')
        assert.ok(root, 'the real bay wrapper remains available to measured effect geometry')
        return { html, phase: root.dataset.terminalPhase, charge: Number(root.dataset.charge), kind: root.dataset.kind,
          role: root.getAttribute('role'), label: root.getAttribute('aria-label'), elite: root.classList.contains('cp-bay--elite'),
          keys: [...root.querySelectorAll('.cp-terminal-key')].map(key => key.classList.contains('cp-terminal-key--decoded')),
          hasArt: !!root.querySelector('.cp-gadget-art'), oldShutters: root.querySelectorAll('.cp-shutter,.cp-door-panel').length }
      } finally { dom.window.close() }
    }

    await t.test('idle and saved partial charge expose their actual gadget identity and three cipher keys', () => {
      for (const charge of [0, 1, 2, 3]) {
        const gadget = charge === 0 ? emptyGadget() : { kind: 'HACKER', charge, elite: false }
        const view = inspect(render(gadget))
        assert.equal(view.phase, charge === 0 ? 'encrypted' : charge === 3 ? 'ready' : 'decrypting')
        assert.equal(view.charge, charge)
        assert.equal(view.role, 'group')
        assert.equal(view.keys.length, 3)
        assert.equal(view.keys.filter(Boolean).length, charge)
        assert.equal(view.hasArt, charge > 0, 'a known partial-charge gadget stays visible')
        assert.equal(view.oldShutters, 0)
        if (charge > 0) { assert.equal(view.kind, gadget.kind); assert.match(view.label, /HACKER/) }
      }
      const restored = inspect(render({ kind: 'DECOY', charge: 2, elite: true }))
      assert.equal(restored.elite, true)
      assert.equal(restored.phase, 'decrypting')
      assert.equal(restored.charge, 2)
      assert.match(restored.label, /Elite/)
    })

    const prior = Array.from({ length: 5 }, emptyGadget)
    prior[2] = { kind: 'DECOY', charge: 1, elite: true }
    const intel = event('intel-collected', 2, { elite: true, positions: [{ reel: 2, row: 1 }],
      intelStacks: [{ reel: 2, row: 1, amount: 3 }] })
    intel.beforeBoard[2][1] = intel.afterBoard[2][1] = 'INTEL'
    const plan = eventPresentationPlan(intel, {}, { gadgets: prior })
    const frameAt = atMs => ({ event: intel, plan, committed: false,
      mark: plan.marks.filter(mark => mark.atMs <= atMs).at(-1) })

    await t.test('stacked Intel changes keys on arrivals and never advances on launch or capped overflow', () => {
      const expected = [
        [0, 1],
        [plan.intelFlights[0].launchMs, 1],
        [plan.intelFlights[0].arrivalMs, 2],
        [plan.intelFlights[1].launchMs, 2],
        [plan.intelFlights[1].arrivalMs, 3],
        [plan.intelFlights[2].arrivalMs, 3],
      ]
      for (const [atMs, charge] of expected) {
        const view = inspect(render(prior[2], frameAt(atMs)))
        assert.equal(view.charge, charge, `presentation charge at ${atMs}ms`)
        assert.equal(view.keys.filter(Boolean).length, charge)
        assert.equal(view.phase, charge === 3 ? 'ready' : 'decrypting')
        assert.equal(view.hasArt, true)
        assert.equal(view.elite, true)
      }
    })

    await t.test('events for another reel cannot change this terminal or activate it', () => {
      const foreign = { event: event('gadget-activated', 4), committed: false }
      const view = inspect(render(prior[2], foreign, 2))
      assert.equal(view.charge, 1)
      assert.equal(view.phase, 'decrypting')
      assert.equal(view.keys.filter(Boolean).length, 1)
    })

    await t.test('deployment keeps three decoded keys; rekeying retains its retiring gadget until commit', () => {
      const charged = { kind: 'DECOY', charge: 3, elite: true }
      const deploying = inspect(render(charged, { event: event('gadget-activated', 2, { elite: true }), committed: false }))
      assert.equal(deploying.phase, 'deploying')
      assert.equal(deploying.charge, 3)
      assert.equal(deploying.keys.filter(Boolean).length, 3)
      const hidden = event('gadget-hidden', 2, { gadget: null, charge: 0, elite: true })
      const pending = inspect(render(charged, { event: hidden, committed: false }))
      assert.equal(pending.phase, 'rekeying')
      assert.equal(pending.charge, 0)
      assert.equal(pending.hasArt, true)
      assert.equal(pending.keys.filter(Boolean).length, 0)
      const before = Array.from({ length: 5 }, emptyGadget); before[2] = charged
      const settled = gadgetsAfterPresentationEvent(before, hidden)[2]
      const complete = inspect(render(settled, { event: hidden, committed: true }))
      assert.equal(complete.phase, 'encrypted')
      assert.equal(complete.charge, 0)
      assert.equal(complete.hasArt, false)
      assert.equal(complete.elite, true, 'Elite persists for subsequent gadgets in the bonus')
    })

    await t.test('reduced motion presents the arrival state without invoking optional Web Animations', async () => {
      const dom = new JSDOM('<div id="root"></div>', { url: 'http://127.0.0.1/isolated-terminal-test' })
      const originals = new Map()
      for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document,
        navigator: dom.window.navigator, Element: dom.window.Element, HTMLElement: dom.window.HTMLElement,
        IS_REACT_ACT_ENVIRONMENT: true })) {
        originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
        Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
      }
      let calls = 0, root
      dom.window.HTMLElement.prototype.animate = () => { calls++; return { cancel() {} } }
      try {
        const { createRoot } = await import('react-dom/client')
        root = createRoot(dom.window.document.getElementById('root'))
        await act(async () => root.render(createElement(GadgetBay, { gadget: prior[2], reel: 2,
          frame: frameAt(plan.intelFlights[0].arrivalMs), reducedMotion: true })))
        assert.equal(dom.window.document.querySelector('.cp-bay').dataset.charge, '2')
        assert.equal(calls, 0)
      } finally {
        if (root) await act(async () => root.unmount())
        for (const [key, descriptor] of originals) {
          if (descriptor) Object.defineProperty(globalThis, key, descriptor)
          else delete globalThis[key]
        }
        dom.window.close()
      }
    })

    await t.test('the state review contains only inert component markup at desktop and phone widths', async () => {
      const gadgets = [emptyGadget(), { kind: 'EMP', charge: 1, elite: false }, { kind: 'DRONE', charge: 2, elite: false },
        { kind: 'HACKER', charge: 3, elite: false }, { kind: 'DECOY', charge: 2, elite: true }]
      const states = gadgets.map((gadget, reel) => ({ gadget, reel, frame: null }))
      const deployed = ['EMP', 'DRONE', 'HACKER', 'LASER', 'DECOY'].map((kind, reel) => ({
        gadget: { kind, charge: 3, elite: reel > 2 }, reel,
        frame: { event: event(reel > 2 ? 'gadget-hidden' : 'gadget-activated', reel,
          { gadget: reel > 2 ? null : kind, charge: reel > 2 ? 0 : 3, elite: reel > 2 }), committed: false }
      }))
      const css = (await Promise.all(['styles.css', 'GadgetBay.css', 'effects/effects.css'].map(path =>
        readFile(new URL(`../src/${path}`, import.meta.url), 'utf8')))).join('\n')
      const sourceAssets = fileURLToPath(new URL('../src/assets/', import.meta.url)).replaceAll('\\', '/')
      const rewriteAssets = html => html.replace(/\/src\/assets\/([^"'&?\s)]+)(?:\?no-inline)?/g,
        (_match, path) => `http://127.0.0.1:5178/@fs/${sourceAssets}${path}`)
      const strip = (cases, phone = false) => `<div class="cipher-protocol review-strip${phone ? ' review-strip--phone' : ''}" inert>${
        cases.map(({ gadget, frame, reel }) => render(gadget, frame, reel, true)).join('')}</div>`
      const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nightwire mission terminal review</title><style>${css}
        html,body{margin:0;background:#061118;color:#dceae7;font:14px Arial,sans-serif}body{padding:24px}h1{font-size:22px}h2{font-size:15px;margin-top:26px}p{max-width:850px;color:#a7bdc0}.review-strip{position:relative;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;width:min(1040px,100%);height:160px;background:transparent;overflow:visible}.review-strip--phone{width:340px;max-width:100%;height:84px;gap:3px}.review-strip *{animation:none!important;transition:none!important}.review-strip .cp-bay{width:100%;height:100%}
      </style><body><h1>STATIC AUTOMATED COMPONENT REVIEW — no gameplay or account</h1><p>Actual package components with isolated display-only fixtures. No scripts, hydration, controller, API, engine, wallet, active controls or forced rounds. Left to right: encrypted, one key, two keys, ready, saved Elite. Second row: deploying and rekeying; the retiring gadget remains until commit.</p><h2>Desktop / charge and saved Elite</h2>${strip(states)}<h2>Desktop / deployment and rekeying</h2>${strip(deployed)}<h2>Phone / charge and saved Elite</h2>${strip(states, true)}<h2>Phone / deployment and rekeying</h2>${strip(deployed, true)}</body></html>`
      assert.doesNotMatch(html, /<script\b|\sonclick=|\/api\//i)
      assert.equal((html.match(/<div\b[^>]*\bdata-terminal-phase="/g) ?? []).length, 20)
      const output = new URL('../../../../../output/cipher-protocol/mission-terminals-review.html', import.meta.url)
      await mkdir(new URL('.', output), { recursive: true })
      await writeFile(output, rewriteAssets(html))
    })
  } finally { await server.close() }
})
