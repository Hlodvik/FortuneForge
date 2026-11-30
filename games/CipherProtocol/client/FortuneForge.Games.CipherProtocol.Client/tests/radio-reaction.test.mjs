import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { selectRadioWinReaction, RADIO_REACTION_MS, RADIO_WIN_THRESHOLDS } from '../dist/types/reactions/radioReaction.js'

test('radio tiers use exact confirmed thresholds and return only the highest tier', () => {
  assert.deepEqual(RADIO_WIN_THRESHOLDS, { excellent: 5, secured: 25, success: 100 })
  for (const [win, tier] of [[499, null], [500, 'excellent'], [2499, 'excellent'], [2500, 'secured'], [9999, 'secured'], [10000, 'success'], [1500000, 'success']]) {
    const reaction = selectRadioWinReaction('settled-spin', win, 100)
    assert.equal(reaction?.tier ?? null, tier)
    if (reaction) { assert.equal(reaction.spinId, 'settled-spin'); assert.equal(reaction.durationMs, RADIO_REACTION_MS) }
  }
  for (const [win, wager] of [[0,100],[-1,100],[100,0],[100,-1],[NaN,100],[Infinity,100],[500.5,100]]) assert.equal(selectRadioWinReaction('s',win,wager),null)
  assert.equal(selectRadioWinReaction('',500,100),null)
})

test('all three packaged original voice files are mono Vorbis and fit the independent presentation window', async () => {
  for (const tier of ['excellent', 'secured', 'success']) {
    const bytes = await readFile(new URL(`../src/assets/audio/original-radio/${tier}.ogg`, import.meta.url))
    assert.equal(bytes.subarray(0,4).toString(),'OggS')
    const identity = bytes.indexOf(Buffer.from([1,118,111,114,98,105,115]))
    assert.ok(identity >= 0); assert.equal(bytes[identity+11],1)
    const rate = bytes.readUInt32LE(identity+12)
    let frames = 0n
    for (let offset = bytes.indexOf('OggS'); offset >= 0; offset = bytes.indexOf('OggS', offset+4)) {
      const position = bytes.readBigUInt64LE(offset+6)
      if (position !== 0xffffffffffffffffn) frames = position
    }
    const duration = Number(frames)/rate*1000
    assert.ok(duration > 800 && duration <= RADIO_REACTION_MS, `${tier}: ${duration}ms`)
  }
})
