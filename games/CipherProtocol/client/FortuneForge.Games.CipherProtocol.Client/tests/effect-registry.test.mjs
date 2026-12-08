import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { atlasPlaybackTracks, atlasPlaybackDurationMs, layeredPlaybackDurationMs, sampleAtlasFrame, validateFrameAtlas } from '../dist/types/effects/framePlayback.js'
import { buildCabinetGeometry } from '../dist/types/effects/cabinetGeometry.js'

// Test-only measured layout, deliberately rectangular and offset from the viewport origin.
const geometry = buildCabinetGeometry({ x: 123, y: 217, width: 720, height: 560 },
  Array.from({ length: 20 }, (_, index) => {
    const reel = Math.floor(index / 4), row = index % 4
    return { position: { reel, row }, box: { x: 123 + 30 + reel * 130, y: 217 + 154 + row * 90, width: 130, height: 90 } }
  }), Array.from({ length: 5 }, (_, reel) => ({ x: 123 + 45 + reel * 125, y: 217 + 18, width: 110, height: 86 })))

test('the actual production registry matches its PNG geometry and every authored track stays in populated cells', async () => {
  const server = await createServer({ configFile: false, root: fileURLToPath(new URL('..', import.meta.url)), server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { EFFECT_ATLASES } = await server.ssrLoadModule('/src/effects/atlasRegistry.ts')
    assert.ok(Object.keys(EFFECT_ATLASES).length > 0)
    const native = [...new Map(Object.values(EFFECT_ATLASES).filter(atlas => !atlas.sampled).map(atlas => [atlas.source, atlas])).values()]
    assert.equal(native.length, 18, 'all frozen native-reference families must be present')
    assert.equal(native.reduce((total, atlas) => total + atlas.frameCount, 0), 177, 'all frozen native-reference stills must be present')
    const unique = [...new Map(Object.values(EFFECT_ATLASES).map(atlas => [atlas.source, atlas])).values()]
    assert.equal(unique.length, 22, '18 native counterparts and four sampled sheets')
    assert.equal(unique.reduce((total, atlas) => total + atlas.frameCount, 0), 233)
    for (const [id, atlas] of Object.entries(EFFECT_ATLASES)) {
      const filename = basename(new URL(atlas.source, 'http://local-art-review').pathname)
      const png = await readFile(new URL(`../src/assets/effects/${filename}`, import.meta.url))
      assert.equal(png.subarray(1, 4).toString(), 'PNG', id)
      const width = png.readUInt32BE(16), height = png.readUInt32BE(20)
      assert.ok(Math.abs(atlas.aspectRatio - width / atlas.columns / (height / atlas.rows)) < .001, `${id}: source frame aspect ratio`)
      assert.ok(Number.isFinite(layeredPlaybackDurationMs(atlas)))
      if (atlas.registration?.frameOffsets) assert.equal(atlas.registration.frameOffsets.length, atlas.frameCount, `${id}: per-frame registration`)
      if (atlas.mask) {
        const mask = EFFECT_ATLASES[atlas.mask.atlas]
        assert.ok(mask && atlas.mask.frame >= 0 && atlas.mask.frame < mask.frameCount, `${id}: valid source-alpha mask frame`)
      }
      for (const track of atlasPlaybackTracks(atlas)) {
        const spec = { ...atlas, ...track }
        validateFrameAtlas(spec)
        assert.ok((track.delayMs ?? 0) >= 0)
        const duration = atlasPlaybackDurationMs(spec)
        for (let elapsed = 0; elapsed <= duration + 100; elapsed += 13) {
          const sample = sampleAtlasFrame(spec, elapsed)
          assert.ok(sample.frame === -1 || sample.frame >= 0 && sample.frame < atlas.frameCount, `${id}: frame outside populated cells`)
          if (sample.frame === -1) assert.equal(sample.visible, false)
        }
      }
    }
  } finally { await server.close() }
})

test('the actual Decoy renderer follows both explicit merge origins and never guesses a legacy origin', async () => {
  const server = await createServer({ configFile: false, root: fileURLToPath(new URL('..', import.meta.url)), server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { CipherEventEffects } = await server.ssrLoadModule('/src/effects/EventEffects.tsx')
    const board = Array.from({ length: 5 }, () => ['TEN', 'J', 'WILD', 'K'])
    const event = { sequence: 1, type: 'wilds-copied', beforeBoard: board, afterBoard: board, positions: [{ reel: 2, row: 2 }], copyEdges: [
      { from: { reel: 1, row: 2 }, to: { reel: 2, row: 2 } }, { from: { reel: 3, row: 2 }, to: { reel: 2, row: 2 } },
    ] }
    const render = () => renderToStaticMarkup(createElement(CipherEventEffects, { c: { frame: { event, committed: false }, reducedMotion: false }, geometry }))
    const merged = render()
    assert.equal((merged.match(/cp-decoy-glyph/g) ?? []).length, 2)
    assert.match(merged, /M 225 379 L 355 379/)
    assert.match(merged, /M 485 379 L 355 379/)
    assert.equal((merged.match(/wild-masked-v2\.png/g) ?? []).length, 2, 'both moving copies use the replacement Wild artwork')
    event.copyEdges = []
    const older = render()
    assert.doesNotMatch(older, /cp-decoy-glyph|animateMotion/)
  } finally { await server.close() }
})

test('ordinary credited wins show source-position way labels without a central counted-win panel', async () => {
  const server = await createServer({ configFile: false, root: fileURLToPath(new URL('..', import.meta.url)), server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { CipherProtocolView } = await server.ssrLoadModule('/src/CipherProtocolView.tsx')
    const board = Array.from({ length: 5 }, () => ['TEN', 'J', 'Q', 'K'])
    const event = { sequence: 1, type: 'win-evaluated', beforeBoard: board, afterBoard: board, positions: [{ reel: 0, row: 0 }], amountCents: 100 }
    const c = { frame: { event, committed: false }, board, outcome: { events: [event] }, gadgets: Array.from({ length: 5 }, () => ({ kind: null, charge: 0, elite: false })),
      multipliers: [1, 1, 1, 1, 1], intelStacks: [], reducedMotion: false, bonusRemaining: null, banned: [], win: 100, busy: true, requesting: false, session: null, status: 'loading' }
    const render = () => renderToStaticMarkup(createElement(CipherProtocolView, { controller: c }))
    assert.match(render(), /cp-way-label/)
    assert.doesNotMatch(render(), /cp-win-callout|cp-big-win-panel/)
    c.frame.committed = true
    assert.match(render(), /cp-way-label/)
    assert.doesNotMatch(render(), /cp-win-callout|cp-big-win-panel/)
  } finally { await server.close() }
})

test('all ten normal and Elite gadget presentations render only the server-specified cells', async () => {
  const server = await createServer({ configFile: false, root: fileURLToPath(new URL('..', import.meta.url)), server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { CipherEventEffects } = await server.ssrLoadModule('/src/effects/EventEffects.tsx')
    const board = Array.from({ length: 5 }, () => ['TEN', 'J', 'Q', 'K'])
    for (const elite of [false, true]) for (const [gadget, type, raster, targets] of [
      ['EMP', 'wilds-added', 'emp-strike', elite ? 8 : 4], ['DRONE', 'wilds-added', 'drone-impact', elite ? 4 : 2],
      ['HACKER', 'ways-expanded', 'hacker-split', 4], ['LASER', 'symbols-removed', 'laser-removal', elite ? 6 : 3],
      ['DECOY', 'wilds-copied', 'decoy-copy', elite ? 6 : 3],
    ]) {
      const event = { sequence: 1, type, gadget, elite, reel: 1, beforeBoard: board, afterBoard: board, positions: Array.from({ length: targets }, (_, i) => ({ reel: Math.floor(i / 4), row: i % 4 })), copyEdges: [] }
      const render = () => renderToStaticMarkup(createElement(CipherEventEffects, { c: { frame: { event, committed: false }, reducedMotion: false }, geometry }))
      const html = render(), expected = gadget === 'EMP' ? elite ? 2 : 1 : targets
      assert.equal((html.match(new RegExp(`data-effect="${raster}"`, 'g')) ?? []).length, expected, `${gadget}/${elite}`)
      event.positions = []
      assert.doesNotMatch(render(), /data-effect=|animateMotion/, `${gadget}/${elite}: no invented fallback target`)
    }
  } finally { await server.close() }
})
