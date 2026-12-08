import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir, access } from 'node:fs/promises'

const standaloneArtwork = ['wild-masked-v2.png', 'decoy-masked-v2.png']

test('the actual library entry installs its game styles when a neutral host imports it', async () => {
  const installed = [], previous = globalThis.document
  globalThis.document = {
    querySelector: () => installed[0] ?? null,
    createElement: () => ({ dataset: {}, textContent: '' }),
    head: { appendChild: node => installed.push(node) },
  }
  try {
    await import('../dist/cipher-protocol.js?release-entry-test')
    assert.equal(installed.length, 1)
    assert.equal(installed[0].dataset.cipherProtocol, 'v1')
    assert.match(installed[0].textContent, /\.cp-board/)
    await import('../dist/cipher-protocol.js?second-neutral-host')
    assert.equal(installed.length, 1, 'multiple game instances must not duplicate styles')
  } finally { if (previous === undefined) delete globalThis.document; else globalThis.document = previous }
})
test('published art resolves beside its package bundle rather than the website root', async () => {
  const entry = await readFile(new URL('../dist/cipher-protocol.js', import.meta.url), 'utf8')
  assert.match(entry, /new URL\("symbols\.png", import\.meta\.url\)/)
  assert.match(entry, /new URL\("gadgets\.png", import\.meta\.url\)/)
  for (const name of standaloneArtwork) assert.ok(entry.includes(`new URL("${name}", import.meta.url)`), `${name} uses a package-relative URL`)
  for (const name of ['symbols.png', 'gadgets.png', 'backdrop.png', ...standaloneArtwork]) await access(new URL(`../dist/${name}`, import.meta.url))
})
test('raster effect packs are emitted with package-relative URLs alongside the release entry', async () => {
  const entry = await readFile(new URL('../dist/cipher-protocol.js', import.meta.url), 'utf8')
  const assets = [...entry.matchAll(/new URL\("([^"\n]+-v\d+\.png)", import\.meta\.url\)/g)].map(match => match[1]).filter(name => !standaloneArtwork.includes(name))
  assert.ok(assets.includes('drone-rocket-v1.png'))
  assert.ok(assets.includes('drone-impact-v1.png'))
  assert.ok(assets.includes('emp-loop-v1.png'))
  assert.ok(assets.includes('emp-strike-v1.png'))
  const sourceSheets = (await readdir(new URL('../src/assets/effects/', import.meta.url))).filter(name => /-v\d+\.png$/.test(name))
  assert.deepEqual([...new Set(assets)].sort(), sourceSheets.sort(), 'every supplied sheet must be registered and shipped')
  const emittedSheets = (await readdir(new URL('../dist/', import.meta.url))).filter(name => /-v\d+\.png$/.test(name) && !standaloneArtwork.includes(name))
  assert.deepEqual(emittedSheets.sort(), sourceSheets.sort(), 'superseded sheets must not remain in the release artifact')
  for (const asset of assets) { assert.ok(!asset.startsWith('/')); await access(new URL(`../dist/${asset}`, import.meta.url)) }
})
