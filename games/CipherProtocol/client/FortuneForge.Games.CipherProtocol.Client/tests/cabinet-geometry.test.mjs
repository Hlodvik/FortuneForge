import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { fileURLToPath } from 'node:url'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'vite'
import { buildCabinetGeometry, cabinetCell, cabinetPoint, cabinetBayPoint, cabinetColumn, EMPTY_CABINET_GEOMETRY } from '../dist/types/effects/cabinetGeometry.js'

// Automated layout fixtures only. No gameplay engine, requests, hydration or playable outcomes.
const rectangle = (x, y, width, height) => ({ x, y, width, height })
function layout(width, height, insetX, insetY, cellWidth, cellHeight) {
  const viewport = rectangle(123, 217, width, height)
  const cells = Array.from({ length: 20 }, (_, index) => {
    const position = { reel: Math.floor(index / 4), row: index % 4 }
    return { position, box: rectangle(viewport.x + insetX + position.reel * (cellWidth + 1), viewport.y + insetY + position.row * cellHeight, cellWidth, cellHeight) }
  })
  const bays = Array.from({ length: 5 }, (_, reel) => rectangle(viewport.x + 35 + reel * (width - 70) / 5, viewport.y + 13, (width - 90) / 5, height * .16))
  return { viewport, cells, bays, geometry: buildCabinetGeometry(viewport, cells, bays) }
}
const layouts = [
  ['desktop', layout(720, 560, 31.2, 160.7, 130.4, 88.3)],
  ['portrait', layout(341, 493, 17.8, 136.2, 59.7, 83.1)],
]
for (const [name, fixture] of layouts) {
  test(`${name}: every effect center and cell/column bound follows the measured non-square grid`, () => {
    const { geometry, viewport, cells, bays } = fixture
    assert.equal(geometry.ready, true)
    for (const { position, box } of cells) {
      assert.deepEqual(cabinetCell(position, geometry), rectangle(box.x - viewport.x, box.y - viewport.y, box.width, box.height))
      assert.deepEqual(cabinetPoint(position, geometry), { x: box.x - viewport.x + box.width / 2, y: box.y - viewport.y + box.height / 2 })
    }
    for (let reel = 0; reel < 5; reel++) {
      const first = cells[reel * 4].box, last = cells[reel * 4 + 3].box
      const column = cabinetColumn(reel, geometry)
      assert.equal(column.x, first.x - viewport.x)
      assert.equal(column.y, first.y - viewport.y)
      assert.equal(column.height, last.y + last.height - first.y)
      assert.deepEqual(cabinetBayPoint(reel, geometry), { x: bays[reel].x - viewport.x + bays[reel].width / 2, y: bays[reel].y - viewport.y + bays[reel].height / 2 })
      const refill = cabinetCell({ reel, row: -1 }, geometry)
      assert.ok(Math.abs(refill.y + refill.height - column.y) < .000001, 'refills begin exactly above the real first row')
    }
    assert.deepEqual(geometry.reelWindow, { x: cells[0].box.x - viewport.x, y: cells[0].box.y - viewport.y,
      width: cells.at(-1).box.x + cells.at(-1).box.width - cells[0].box.x,
      height: cells.at(-1).box.y + cells.at(-1).box.height - cells[0].box.y })
  })
}

test('zero-size or incomplete layout does not invent effect locations', () => {
  const { viewport, cells, bays } = layouts[0][1]
  assert.equal(buildCabinetGeometry({ ...viewport, height: 0 }, cells, bays), EMPTY_CABINET_GEOMETRY)
  assert.equal(buildCabinetGeometry(viewport, cells.slice(1), bays), EMPTY_CABINET_GEOMETRY)
})

test('actual win-cell rasters cover the measured cells at both screen shapes', async () => {
  const server = await createServer({ configFile: false, root: fileURLToPath(new URL('..', import.meta.url)), server: { middlewareMode: true, hmr: false }, appType: 'custom' })
  try {
    const { CipherEventEffects } = await server.ssrLoadModule('/src/effects/EventEffects.tsx')
    const { CabinetSymbol } = await server.ssrLoadModule('/src/CabinetSymbol.tsx')
    const { FrameSprite } = await server.ssrLoadModule('/src/effects/FrameSprite.tsx')
    const board = Array.from({ length: 5 }, () => ['TEN', 'J', 'Q', 'K'])
    const positions = Array.from({ length: 20 }, (_, index) => ({ reel: Math.floor(index / 4), row: index % 4 }))
    const event = { sequence: 0, type: 'win-evaluated', amountCents: 100, positions, beforeBoard: board, afterBoard: board,
      reelMultipliers: [1, 1, 1, 1, 1], intelStacks: [], drops: [], refillPositions: [] }
    const scenes = []
    for (const [name, { geometry }] of layouts) {
      const markup = renderToStaticMarkup(createElement(CipherEventEffects, { c: { frame: { event }, reducedMotion: false }, geometry }))
      assert.match(markup, /preserveAspectRatio="none" visibility="visible"/)
      const boxes = [...markup.matchAll(/<foreignObject x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)">/g)].slice(0, 20)
      assert.equal(boxes.length, 20)
      boxes.forEach((box, index) => {
        const expected = cabinetCell(positions[index], geometry)
        for (const [actual, value] of [[box[1], expected.x], [box[2], expected.y], [box[3], expected.width], [box[4], expected.height]])
          assert.ok(Math.abs(Number(actual) - value) < .000001)
      })
      const glyphs = positions.map(position => {
        const box = cabinetCell(position, geometry)
        return `<div class="cp-cell" style="left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px">${renderToStaticMarkup(createElement(CabinetSymbol, { symbol: board[position.reel][position.row] }))}</div>`
      }).join('')
      scenes.push(`<h2>${name} measured cell rectangles</h2><div class="cp-playfield" style="width:${geometry.width}px;height:${geometry.height}px">${glyphs}${markup}</div>`)
    }
    for (const [effect, width, height] of [['win-cell', 130, 88], ['win-column', 80, 300]]) {
      scenes.push(`<h2>${effect}: oversized artwork stays centered</h2><div class="review-oversize" style="width:${width}px;height:${height}px">${renderToStaticMarkup(createElement(FrameSprite, { effect, reducedMotion: true }))}</div>`)
    }
    const effectsCss = await readFile(new URL('../src/effects/effects.css', import.meta.url), 'utf8')
    const symbolCss = await readFile(new URL('../src/CabinetSymbol.css', import.meta.url), 'utf8')
    const assetRoot = `http://127.0.0.1:5178/@fs/${fileURLToPath(new URL('../src/assets/', import.meta.url)).replaceAll('\\', '/')}`
    const rewriteAssets = html => html.replace(/\/src\/assets\/([^"'&?\s)]+)(?:\?no-inline)?/g, (_match, path) => `${assetRoot}${path}`)
    const html = `<!doctype html><meta charset="utf-8"><title>Nightwire automated highlight alignment fixture</title><style>${effectsCss}${symbolCss}
      body{margin:24px;background:#071118;color:#eff5ed;font:16px Arial,sans-serif}h1{font-size:20px}h2{font-size:16px;margin-top:40px}.cp-playfield{position:relative;background:#0b2529;border:1px solid #76d4c4}.cp-cell{position:absolute;container-type:size;outline:1px solid #547577}.cp-symbol{display:block;position:absolute;inset:0;width:min(90cqw,90cqh);height:min(90cqw,90cqh);margin:auto;background-size:400% 400%;background-repeat:no-repeat}.cp-effects{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}.review-oversize{position:relative;margin:80px;border:1px solid #76d4c4}.review-oversize:before,.review-oversize:after{content:'';position:absolute;background:#ffcc56;z-index:5;pointer-events:none}.review-oversize:before{left:50%;top:-20px;width:1px;height:calc(100% + 40px)}.review-oversize:after{top:50%;left:-20px;height:1px;width:calc(100% + 40px)}*{animation:none!important;transition:none!important}
    </style><h1>Static automated alignment fixture — no gameplay, accounts or requests</h1><p>Production symbol/effect components with inert test-only layout data. Cell outlines and crosshairs mark measured target centers.</p>${scenes.join('')}`
    assert.doesNotMatch(html, /<script\b|\sonclick=|\/api\//i)
    const output = new URL('../../../../../output/cipher-protocol/highlight-alignment-review.html', import.meta.url)
    await mkdir(new URL('.', output), { recursive: true })
    await writeFile(output, rewriteAssets(html))
  } finally { await server.close() }
})
