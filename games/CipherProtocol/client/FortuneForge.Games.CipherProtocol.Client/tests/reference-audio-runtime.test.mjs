import test from 'node:test'
import assert from 'node:assert/strict'
import { createReferenceAudioRuntime, referenceAudioDiagnostics } from '../dist/types/audio/referenceVoiceBank.js'
import { CabinetAudioScheduler } from '../dist/types/audio/scheduler.js'

const flush = () => new Promise(resolve => setImmediate(resolve))
function fakeContext(decode = async bytes => ({ duration: 2, clip: new Uint8Array(bytes)[0] })) {
  const sources = [], gains = [], values = []
  const parameter = () => ({ value: 1, cancelScheduledValues() {}, setValueAtTime(value, at) { this.value = value; values.push([value, at]) }, linearRampToValueAtTime(value, at) { this.value = value; values.push([value, at]) } })
  const node = extra => ({ connect(destination) { this.destination = destination }, disconnect() { this.disconnected = true }, ...extra })
  const context = { state: 'running', currentTime: 10, destination: node(), closed: 0, decoded: 0,
    resume: async () => {}, close: async () => { context.closed++; context.state = 'closed' },
    decodeAudioData: bytes => { context.decoded++; return decode(bytes) },
    createGain: () => { const gain = node({ gain: parameter() }); gains.push(gain); return gain },
    createBufferSource: () => { const source = node({ starts: [], stops: [], onended: null, start(...args) { this.starts.push(args) }, stop(...args) { this.stops.push(args) } }); sources.push(source); return source },
  }
  return { context, sources, gains, values }
}
function pack(loadEncoded = async id => Uint8Array.of(id === 'two' ? 2 : 1).buffer) {
  return { clips: { one: { url: 'one.ogg' }, two: { url: 'two.ogg' } }, roles: {
    'paper-flick': { clips: ['one'] }, 'rocket-impact': { clips: ['one'], restart: true },
    'win-count': { clips: ['one'], loop: true, releaseMs: 200 },
    'scatter-land': { clips: ['one', 'two'], gain: 1.2 },
  }, music: { base: 'one', bonus: 'two', gain: .68, crossfadeMs: 600, duckMs: 250 }, mix: { masterGain: .5, effectsGain: 1, musicGain: .7 }, loadEncoded }
}
async function setup(assetPack = pack(), decode) {
  const fake = fakeContext(decode), runtime = createReferenceAudioRuntime({ context: fake.context, loadPack: async () => assetPack })
  await runtime.resume(); return { ...fake, runtime }
}

test('recorded one-shots preserve full natural tails and release their scheduler handles on completion', async () => {
  const { runtime, sources, context } = await setup()
  const scheduler = new CabinetAudioScheduler(step => runtime.play(step.cue))
  scheduler.schedule([{ atMs: 0, tag: 'event', kind: 'sound', cue: { sound: 'paper-flick', durationMs: 5 } }])
  await flush(); assert.equal(sources.length, 1); assert.deepEqual(sources[0].stops, [])
  assert.equal(sources[0].starts[0].length, 2, 'no synthetic duration truncates a one-shot')
  scheduler.transition(); assert.deepEqual(sources[0].stops, [])
  sources[0].onended(); assert.equal(scheduler.voices.size, 0)
  scheduler.cancel(); runtime.close(); runtime.close(); assert.equal(context.closed, 1)
})

test('canceling a request before decode completes never starts it after the asset arrives', async () => {
  let complete
  const { runtime, sources } = await setup(pack(() => new Promise(resolve => { complete = resolve })))
  const stop = runtime.play({ sound: 'paper-flick' }); stop()
  complete(Uint8Array.of(1).buffer); await flush()
  assert.equal(sources.length, 0); runtime.close()
})

test('a delayed full-buffer loop joins at its original phase and keeps the original end plus release', async () => {
  let decoded
  const { runtime, sources, context } = await setup(pack(), () => new Promise(resolve => { decoded = resolve }))
  const stop = runtime.play({ sound: 'win-count', durationMs: 5_000, offsetMs: 2_500 })
  await flush(); context.currentTime = 10.3; decoded({ duration: 2 }); await flush()
  assert.equal(sources[0].loop, true)
  assert.ok(Math.abs(sources[0].starts[0][1] - .8) < .0001)
  assert.deepEqual(sources[0].stops, [[15.2]])
  stop(); runtime.close()
})

test('explicit cancellation still stops a fading loop retained across an ordinary transition', async () => {
  const { runtime, sources } = await setup(), scheduler = new CabinetAudioScheduler(step => runtime.play(step.cue))
  scheduler.schedule([{ atMs: 0, tag: 'counter', kind: 'sound', cue: { sound: 'win-count' } }]); await flush()
  scheduler.cancel(['counter'], 200); scheduler.transition()
  assert.deepEqual(sources[0].stops, [[10.2]])
  scheduler.cancel(); assert.deepEqual(sources[0].stops.at(-1), [])
  assert.equal(scheduler.voices.size, 0); runtime.close()
})

test('normal music prepares reuse the same bed and a superseded pending mode cannot start late', async () => {
  let bonus
  const { runtime, sources } = await setup(pack(id => id === 'two' ? new Promise(resolve => { bonus = resolve }) : Promise.resolve(Uint8Array.of(1).buffer)))
  runtime.setMode('base'); await flush(); runtime.setMode('base'); await flush()
  assert.equal(sources.length, 1)
  runtime.setMode('bonus'); runtime.setMode('base'); bonus(Uint8Array.of(2).buffer); await flush()
  assert.equal(sources.length, 1); assert.deepEqual(sources[0].stops, [])
  runtime.stopMusic(); assert.deepEqual(sources[0].stops.at(-1), []); runtime.close()
})

test('music mode crossfade and duck use the source timings and all music voices stop on cleanup', async () => {
  const { runtime, sources, gains, context } = await setup()
  runtime.setMode('base'); await flush(); context.currentTime = 11; runtime.setMode('bonus'); await flush()
  assert.equal(sources.length, 2); assert.deepEqual(sources[0].stops.at(-1), [11.6])
  assert.equal(gains[0].gain.value, .5); assert.ok(Math.abs(gains[2].gain.value - .476) < .0001)
  runtime.duck(true); assert.equal(gains[2].gain.value, 0)
  runtime.duck(false); assert.ok(Math.abs(gains[2].gain.value - .476) < .0001)
  runtime.close(); assert.ok(sources.every(source => source.disconnected))
})

test('failed music loads are retryable and do not leave a phantom pending bed', async () => {
  let attempts = 0
  const { runtime, sources } = await setup(pack(async () => ++attempts === 1 ? undefined : Uint8Array.of(1).buffer))
  runtime.setMode('base'); await flush(); assert.equal(sources.length, 0)
  runtime.setMode('base'); await flush(); assert.equal(sources.length, 1)
  runtime.close()
})

test('source variants are one-based and restart policy replaces a prior recorded voice', async () => {
  const { runtime, sources } = await setup()
  runtime.play({ sound: 'scatter-land', variant: 1 }); await flush(); assert.equal(sources[0].buffer.clip, 1)
  runtime.play({ sound: 'scatter-land', variant: 2 }); await flush(); assert.equal(sources[1].buffer.clip, 2)
  runtime.play({ sound: 'rocket-impact' }); await flush(); runtime.play({ sound: 'rocket-impact' }); await flush()
  assert.deepEqual(sources[2].stops.at(-1), []); runtime.close()
})

test('missing source roles remain silent and closing during decode cannot revive audio', async () => {
  let decoded
  const { runtime, sources, context } = await setup(pack(), () => new Promise(resolve => { decoded = resolve }))
  runtime.play({ sound: 'reel-spin' }); runtime.play({ sound: 'emp-charge' }); runtime.play({ sound: 'laser-charge' })
  assert.equal(context.decoded, 0)
  runtime.play({ sound: 'paper-flick' }); await flush(); runtime.close(); decoded({ duration: 2 }); await flush()
  assert.equal(sources.length, 0); assert.equal(referenceAudioDiagnostics().contexts, 0)
})
