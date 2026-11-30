import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
async function audioFiles(directory) {
  const files = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory)
    if (entry.isDirectory()) files.push(...await audioFiles(path))
    else if (entry.name.endsWith('.ogg')) files.push(path)
  }
  return files
}

test('the active release graph ships every recorded Ogg unchanged with package-relative URLs', async () => {
  const source = await audioFiles(new URL('../src/assets/audio/reference-v20/', import.meta.url))
  assert.equal(source.length, 45)
  const sourceHashes = (await Promise.all(source.map(async path => digest(await readFile(path))))).sort()
  assert.equal(new Set(sourceHashes).size, 45)
  const originals = await audioFiles(new URL('../src/assets/audio/original-radio/', import.meta.url))
  assert.equal(originals.length, 3)
  const originalHashes = (await Promise.all(originals.map(async path => digest(await readFile(path))))).sort()
  assert.equal(new Set([...sourceHashes, ...originalHashes]).size, 48, 'original voices remain separate from the 45 captured recordings')
  const pending = [new URL('../dist/cipher-protocol.js', import.meta.url)], visited = new Set(), assets = new Map()
  while (pending.length) {
    const chunk = pending.pop()
    if (visited.has(chunk.href)) continue
    visited.add(chunk.href)
    const code = await readFile(chunk, 'utf8')
    assert.doesNotMatch(code, /https?:\/\/meta-gaming\.live\.engine\.io|sessionID=/, 'runtime must use packaged audio, not captured sessions or remote hotlinks')
    for (const match of code.matchAll(/(?:from\s*|import\s*\(\s*|import\s*)["'](\.[^"']+\.js)["']/g)) pending.push(new URL(match[1], chunk))
    for (const match of code.matchAll(/new URL\(\s*["']([^"']+\.ogg)["']\s*,\s*import\.meta\.url\s*\)/g)) {
      assert.ok(!/^(?:\/|https?:|data:)/.test(match[1]), match[1])
      const asset = new URL(match[1], chunk)
      assets.set(asset.href, digest(await readFile(asset)))
    }
  }
  assert.equal(assets.size, 48, '45 recordings plus three original voices must be reachable through the actual lazy registry import')
  const emitted = [...assets.values()]
  assert.deepEqual(emitted.filter(hash => sourceHashes.includes(hash)).sort(), sourceHashes, 'all 45 reference recordings retain their exact bytes')
  assert.deepEqual(emitted.filter(hash => originalHashes.includes(hash)).sort(), originalHashes, 'all three original radio clips retain their packaged bytes')
})

test('the reference registry has real local clips for every audible role and no fabricated charge or reel-spin sound', async () => {
  const server = await createServer({ configFile: false, root: fileURLToPath(new URL('..', import.meta.url)), server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { REFERENCE_AUDIO_ASSETS: reference, GAME_AUDIO_ASSETS: assets, GAME_ROLE_BINDINGS: roles, REFERENCE_SILENT_CUES: silent } = await server.ssrLoadModule('/src/audio/referenceAssets.ts')
    const { CIPHER_SOUNDS } = await server.ssrLoadModule('/src/audio/types.ts')
    assert.equal(Object.keys(reference).length, 45)
    assert.equal(Object.keys(assets).length, 48)
    assert.deepEqual([...silent].sort(), ['emp-charge', 'laser-charge', 'reel-spin'])
    for (const sound of CIPHER_SOUNDS) {
      if (silent.includes(sound)) { assert.ok(!roles[sound]?.clips.length); continue }
      assert.ok(roles[sound]?.clips.length, sound)
      for (const key of roles[sound].clips) assert.ok(assets[key], `${sound}: ${key}`)
    }
    assert.equal(roles['tier-max'].clips[0], roles['tier-epic'].clips[0])
    assert.equal(roles['drone-rotor'].loop ?? false, false, 'reference rotor is a one-shot recording')
    assert.equal(roles.anticipation.loop, true)
  } finally { await server.close() }
})
