import test from 'node:test'
import assert from 'node:assert/strict'
import { CIPHER_SOUNDS, createCipherAudio } from '../dist/types/audio.js'
import { cabinetAudioScore, retimeAudioScore } from '../dist/types/audio/eventScore.js'
import { createWebAudioRuntime } from '../dist/types/audio/voiceBank.js'
import { buildCabinetWinPlan, TOTAL_WIN_TIMING } from '../dist/types/winPresentation.js'

const board = Array.from({ length: 5 }, () => ['TEN', 'J', 'Q', 'K'])
const event = (type, extra = {}) => ({ sequence: 1, type, beforeBoard: board, afterBoard: board, positions: [], reelMultipliers: [1, 1, 1, 1, 1], intelStacks: [], drops: [], refillPositions: [], ...extra })
const plan = extra => ({ durationMs: 1_200, commitMs: 630, motionMs: 240, collectionPulseMs: 0, effectStartMs: 0, launchStaggerMs: 130, projectileTargets: [], intelFlights: [], initialCharge: 0, initialChargeKnown: true, marks: [], columns: [], rasters: [], ...extra })
const names = score => score.filter(step => step.kind === 'sound').map(step => step.cue.sound)

function clock() {
  let now = 0, sequence = 0
  const pending = new Map()
  return {
    timers: { setTimeout(callback, delayMs) { const token = ++sequence; pending.set(token, { at: now + delayMs, callback }); return token }, clearTimeout(token) { pending.delete(token) } },
    advance(ms) {
      const end = now + ms
      for (;;) {
        const next = [...pending].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]
        if (!next || next[1].at > end) break
        now = next[1].at; pending.delete(next[0]); next[1].callback()
      }
      now = end
    },
    get pending() { return pending.size },
    get now() { return now },
  }
}

function fakeRuntime(deferred = false) {
  let running = !deferred, resolve
  const resumed = deferred ? new Promise(done => { resolve = () => { running = true; done() } }) : Promise.resolve()
  const sounds = [], active = new Set(), modes = [], ducks = []
  let music = false, closed = false, musicStops = 0, musicStarts = 0, currentMode
  return {
    sounds, active, modes, ducks,
    resolve: () => resolve?.(),
    get music() { return music }, get closed() { return closed },
    get musicStops() { return musicStops }, get musicStarts() { return musicStarts },
    resume: () => resumed, isRunning: () => running && !closed,
    play(cue) {
      const voice = { ...cue, stopped: false }; sounds.push(voice); active.add(voice)
      const stop = () => { voice.stopped = true; active.delete(voice) }
      stop.preserveOnTransition = !cue.loop
      stop.fadeOut = durationMs => { voice.fadingMs = durationMs; stop.preserveOnTransition = true }
      return stop
    },
    setMode(mode) { if (!music || currentMode !== mode) musicStarts++; currentMode = mode; modes.push(mode); music = true }, duck(value) { ducks.push(value) }, stopMusic() { musicStops++; music = false },
    close() { closed = true; running = false; music = false },
  }
}

function visibility() {
  const listeners = new Set()
  return { hidden: false, listeners, addEventListener(type, listener) { if (type === 'visibilitychange') listeners.add(listener) }, removeEventListener(type, listener) { listeners.delete(listener) }, hide() { this.hidden = true; for (const listener of listeners) listener() } }
}

async function setup(options = {}) {
  const time = clock(), runtime = fakeRuntime(), visible = visibility()
  const audio = createCipherAudio({ createRuntime: () => runtime, timers: time.timers, now: () => time.now, visibility: visible, ...options })
  await audio.unlock()
  return { audio, time, runtime, visible }
}

test('zero wins and model bookkeeping never fall back to a generic tone', () => {
  for (const type of ['win-evaluated', 'max-win', 'gadget-revealed', 'specials-collected', 'symbols-dropped'])
    assert.deepEqual(cabinetAudioScore(event(type, { amountCents: 0 }), plan()), [])
})

test('Intel sound follows each supplied flight and arrival, including held charge', () => {
  const score = cabinetAudioScore(event('intel-collected', { reel: 2 }), plan({ initialCharge: 1, intelFlights: [
    { position: { reel: 2, row: 3 }, paperIndex: 0, launchMs: 185, arrivalMs: 425, charge: 2 },
    { position: { reel: 2, row: 3 }, paperIndex: 1, launchMs: 617, arrivalMs: 857, charge: 3 },
    { position: { reel: 2, row: 3 }, paperIndex: 2, launchMs: 947, arrivalMs: 1_187, charge: 3 },
  ] }))
  assert.deepEqual(score.filter(step => step.kind === 'sound' && step.cue.sound === 'paper-flick').map(step => step.atMs), [185, 617, 947])
  assert.deepEqual(score.filter(step => step.kind === 'sound' && step.cue.sound === 'paper-land').map(step => step.atMs), [425, 857, 1_187])
  assert.deepEqual(score.filter(step => step.kind === 'sound' && step.cue.sound === 'shutter-open').map(step => step.atMs), [425, 857])
  assert.ok(!names(score).includes('gadget-reveal'))
})

test('legacy Intel with unknown charge invents no papers, motor steps or first-reveal cue', () => {
  assert.deepEqual(cabinetAudioScore(event('intel-collected', { positions: [{ reel: 0, row: 0 }] }), plan({ initialChargeKnown: false })), [])
})

test('recorded source gaps remain silent and the Drone propeller is a single fire one-shot', () => {
  for (const gadget of ['EMP', 'LASER']) assert.deepEqual(cabinetAudioScore(event('gadget-activated', { gadget }), plan()), [])
  const fire = cabinetAudioScore(event('gadget-activated', { gadget: 'DRONE' }), plan())
  assert.deepEqual(names(fire), ['drone-rotor']); assert.ok(!fire[0].cue.loop)
  const flight = cabinetAudioScore(event('wilds-added', { gadget: 'DRONE' }), plan({ projectileTargets: [{ position: { reel: 0, row: 0 }, launchMs: 0, contactMs: 620 }] }))
  assert.ok(!names(flight).includes('drone-rotor'))
})

test('reel landings select cumulative Scatter tiers and source Chip/Intel alternatives', () => {
  const landed = board.map(reel => [...reel])
  landed[0][0] = 'SCATTER'; landed[1][0] = 'SCATTER'; landed[1][1] = 'SCATTER'
  landed[2][0] = 'CHIP'; landed[3][0] = 'INTEL'
  const score = cabinetAudioScore(event('reels-settled', { afterBoard: landed }), plan({ reelLandings: Array.from({ length: 5 }, (_, reel) => ({ reel, atMs: 380 + reel * 65 })) }))
  assert.deepEqual(names(score), ['scatter-land', 'scatter-land', 'chip-land', 'paper-land', 'reel-land'])
  assert.deepEqual(score.slice(0, 2).map(step => step.cue.variant), [1, 3])
})

test('Drone launches and contacts use the supplied targets instead of inferred targets or fixed offsets', () => {
  const score = cabinetAudioScore(event('wilds-added', { gadget: 'DRONE', reel: 1 }), plan({ projectileTargets: [
    { position: { reel: 4, row: 2 }, launchMs: 7, contactMs: 127 },
    { position: { reel: 0, row: 1 }, launchMs: 180, contactMs: 910 },
  ] }))
  const launches = score.filter(step => step.kind === 'sound' && step.cue.sound === 'rocket-whoosh')
  assert.deepEqual(launches.map(step => [step.atMs, step.cue.durationMs]), [[7, 120], [180, 730]])
  assert.deepEqual(score.filter(step => step.kind === 'sound' && step.cue.sound === 'rocket-impact').map(step => [step.atMs, step.cue.reel]), [[127, 4], [910, 0]])
})

test('normal way groups have pay cues but no invented central counter or tiers', () => {
  const win = event('win-evaluated', { amountCents: 200, positions: [{ reel: 0, row: 0 }] })
  const score = cabinetAudioScore(win, plan({ win: buildCabinetWinPlan(win, { wagerCents: 100 }) }))
  assert.deepEqual(names(score), ['way-pay'])
})

test('banner timing and tier transitions come from the shared money plan', () => {
  const win = event('win-evaluated', { amountCents: 5_000, positions: [{ reel: 0, row: 0 }] })
  const money = buildCabinetWinPlan(win, { wagerCents: 100 })
  const score = cabinetAudioScore(win, plan({ win: money }))
  assert.equal(score.find(step => step.kind === 'sound' && step.cue.sound === 'win-count').atMs, money.banner.atMs)
  assert.deepEqual(score.filter(step => step.kind === 'sound' && step.cue.sound.startsWith('tier-')).map(step => step.atMs), money.banner.tiers.map(tier => tier.atMs))
  assert.equal(score.find(step => step.kind === 'sound' && step.cue.sound === 'win-music').atMs, money.banner.atMs + 500)
})

test('ordinary events retain started one-shot tails but cancel pending target starts', async () => {
  const { audio, time, runtime } = await setup()
  audio.cue(event('wilds-added', { gadget: 'DRONE' }), plan({ projectileTargets: [{ position: { reel: 0, row: 0 }, launchMs: 0, contactMs: 620 }] }))
  assert.ok(runtime.active.size > 0)
  audio.cue(event('gadget-revealed'), plan())
  assert.ok(runtime.active.size > 0); assert.equal(time.pending, 0)
  time.advance(10_000)
  assert.ok(!runtime.sounds.some(sound => sound.sound === 'rocket-impact'))
  audio.stopPresentation(); assert.equal(runtime.active.size, 0); audio.close()
})

test('mute cancels existing and future voices and events received while muted do not replay on unmute', async () => {
  const { audio, time, runtime } = await setup()
  audio.startSpin(); audio.mute(true)
  assert.equal(runtime.active.size, 0); assert.equal(runtime.music, false)
  audio.cue(event('intel-collected', { reel: 1 }), plan({ intelFlights: [{ position: { reel: 1, row: 0 }, paperIndex: 0, launchMs: 150, arrivalMs: 390, charge: 1 }] }))
  audio.mute(false); time.advance(5_000)
  assert.deepEqual(runtime.sounds.map(sound => sound.sound), ['spin-press'])
  audio.close()
})

test('music mute stops only music while scheduled impacts, counter sounds and radio speech continue', async () => {
  const { audio, time, runtime } = await setup()
  audio.cue(event('wilds-added', { gadget: 'DRONE' }), plan({ projectileTargets: [{ position: { reel: 0, row: 0 }, launchMs: 0, contactMs: 620 }] }))
  const rocket = runtime.sounds.find(sound => sound.sound === 'rocket-whoosh')
  audio.muteMusic(true)
  assert.equal(runtime.music, false); assert.equal(rocket.stopped, false)
  time.advance(620)
  assert.ok(runtime.sounds.some(sound => sound.sound === 'rocket-impact'))

  const win = event('win-evaluated', { amountCents: 10_000, positions: [{ reel: 0, row: 0 }] })
  const money = buildCabinetWinPlan(win, { wagerCents: 100 })
  audio.cue(win, plan({ win: money })); audio.radioReaction('excellent')
  time.advance(money.banner.atMs + 600)
  assert.ok(runtime.sounds.some(sound => sound.sound === 'win-count'))
  assert.ok(runtime.sounds.some(sound => sound.sound === 'radio-excellent'))
  assert.ok(!runtime.sounds.some(sound => sound.sound === 'win-music'))
  audio.finishWinCounter(); audio.dismissWin()
  assert.ok(!runtime.sounds.some(sound => sound.sound === 'win-music-end'))
  audio.muteMusic(false)
  assert.equal(runtime.music, true)
  audio.close()
})

test('muting music during an active win loop does not stop its counter or cancel completion', async () => {
  const { audio, time, runtime } = await setup()
  const win = event('win-evaluated', { amountCents: 1_500, positions: [{ reel: 0, row: 0 }] })
  const money = buildCabinetWinPlan(win, { wagerCents: 100 })
  audio.cue(win, plan({ win: money })); time.advance(money.banner.atMs + 600)
  const music = runtime.sounds.find(sound => sound.sound === 'win-music')
  const counter = runtime.sounds.find(sound => sound.sound === 'win-count')
  assert.ok(music && counter)
  audio.muteMusic(true)
  assert.equal(music.stopped, true); assert.equal(counter.stopped, false)
  time.advance(money.banner.countUpMs)
  assert.equal(runtime.sounds.filter(sound => sound.sound === 'win-end').length, 1)
  assert.ok(!runtime.sounds.some(sound => sound.sound === 'win-music-end'))
  audio.close()
})

test('backgrounding stops music, reel/event voices and pending event work', async () => {
  const { audio, time, runtime, visible } = await setup()
  audio.startSpin(); audio.startOutro(); const soundsBeforeHide = runtime.sounds.length; visible.hide()
  assert.equal(runtime.active.size, 0); assert.equal(runtime.music, false); assert.equal(time.pending, 0)
  time.advance(10_000)
  assert.equal(runtime.sounds.length, soundsBeforeHide)
  audio.close(); assert.equal(visible.listeners.size, 0)
})

test('sound audition is solo and never starts or leaves a background bed', async () => {
  const { audio, runtime } = await setup()
  assert.equal(runtime.music, true)
  audio.playSound('paper-flick')
  assert.equal(runtime.music, false)
  assert.deepEqual(runtime.sounds.map(sound => sound.sound), ['paper-flick'])
  audio.playSound('win-count')
  assert.equal(runtime.sounds.at(-1).durationMs, 1_200)
  assert.equal(runtime.active.size, 1)
  audio.close()
})

test('a first zero-offset cue waits for asynchronous unlock', async () => {
  const runtime = fakeRuntime(true), time = clock()
  const audio = createCipherAudio({ createRuntime: () => runtime, timers: time.timers, visibility: null })
  const unlocked = audio.unlock(); audio.startSpin()
  assert.equal(runtime.sounds.length, 0)
  runtime.resolve(); await unlocked; await Promise.resolve()
  assert.deepEqual(runtime.sounds.map(sound => sound.sound), ['spin-press'])
  audio.close()
})

test('ordinary consecutive spins preserve the existing music bed and current offset', async () => {
  const { audio, runtime } = await setup()
  audio.startSpin(); audio.cue(event('gadget-revealed'), plan()); audio.startSpin()
  assert.equal(runtime.musicStarts, 1); assert.equal(runtime.musicStops, 0)
  assert.deepEqual(runtime.sounds.map(sound => sound.sound), ['spin-press', 'spin-press'])
  audio.close()
})

test('UI feedback does not cancel an in-flight event, its future contact or music', async () => {
  const { audio, runtime, time } = await setup()
  audio.cue(event('wilds-added', { gadget: 'DRONE' }), plan({ projectileTargets: [{ position: { reel: 0, row: 0 }, launchMs: 0, contactMs: 620 }] }))
  const pending = time.pending
  audio.ui('ui-click')
  assert.equal(time.pending, pending); assert.equal(runtime.musicStops, 0)
  time.advance(620)
  assert.ok(runtime.sounds.some(sound => sound.sound === 'rocket-impact'))
  assert.ok(runtime.sounds.some(sound => sound.sound === 'ui-click'))
  audio.close()
})

test('original radio speech layers over a live win counter and never changes its duck or music', async () => {
  const { audio, runtime, time } = await setup()
  const win = event('win-evaluated', { amountCents: 10_000, positions: [{ reel: 0, row: 0 }] })
  const money = buildCabinetWinPlan(win, { wagerCents: 100 })
  audio.cue(win, plan({ win: money })); time.advance(money.banner.atMs + 600)
  const count = runtime.sounds.find(sound => sound.sound === 'win-count'), music = runtime.sounds.find(sound => sound.sound === 'win-music')
  const pending = time.pending, ducks = [...runtime.ducks]
  audio.radioReaction('success')
  assert.equal(time.pending, pending); assert.deepEqual(runtime.ducks, ducks)
  assert.equal(count.stopped, false); assert.equal(music.stopped, false)
  const speech = runtime.sounds.find(sound => sound.sound === 'radio-success')
  assert.ok(speech); audio.finishWinCounter(); assert.equal(speech.stopped, true)
  assert.equal(music.stopped, false); audio.close()
})

test('radio natural tails cross ordinary events but a new spin cancels the previous transmission', async () => {
  const { audio, runtime } = await setup()
  audio.radioReaction('excellent')
  const speech = runtime.sounds.at(-1)
  audio.cue(event('bonus-ended'), plan())
  assert.equal(speech.stopped, false)
  audio.startSpin(); assert.equal(speech.stopped, true)
  audio.close()
})

test('only the latest pending radio reaction can start after unlock and it retains elapsed speech time', async () => {
  const runtime = fakeRuntime(true), time = clock()
  const audio = createCipherAudio({ createRuntime: () => runtime, timers: time.timers, now: () => time.now, visibility: null })
  const unlocking = audio.unlock(); audio.radioReaction('excellent'); audio.radioReaction('secured')
  time.advance(500); runtime.resolve(); await unlocking; await Promise.resolve()
  assert.deepEqual(runtime.sounds.map(sound => [sound.sound, sound.offsetMs]), [['radio-secured',500]])
  audio.close()
})

for (const action of ['stopPresentation', 'close', 'mute']) test(`radio pending decode/resume is canceled by ${action}`, async () => {
  const runtime = fakeRuntime(true), time = clock()
  const audio = createCipherAudio({ createRuntime: () => runtime, timers: time.timers, now: () => time.now, visibility: null })
  const unlocking = audio.unlock(); audio.radioReaction('success'); action === 'mute' ? audio.mute(true) : audio[action]()
  runtime.resolve(); await unlocking; await Promise.resolve(); time.advance(10_000)
  assert.equal(runtime.sounds.length,0); audio.close()
})

test('delayed unlock preserves the visual contact time and drops expired one-shots', async () => {
  const runtime = fakeRuntime(true), time = clock()
  const audio = createCipherAudio({ createRuntime: () => runtime, timers: time.timers, now: () => time.now, visibility: null })
  const unlocked = audio.unlock()
  audio.cue(event('wilds-added', { gadget: 'DRONE' }), plan({ projectileTargets: [
    { position: { reel: 0, row: 0 }, launchMs: 0, contactMs: 620 },
  ] }))
  time.advance(500); runtime.resolve(); await unlocked; await Promise.resolve()
  assert.equal(runtime.sounds.find(sound => sound.sound === 'rocket-whoosh').durationMs, 120)
  assert.equal(runtime.sounds.find(sound => sound.sound === 'rocket-whoosh').offsetMs, 500)
  time.advance(119); assert.ok(!runtime.sounds.some(sound => sound.sound === 'rocket-impact'))
  time.advance(1); assert.ok(runtime.sounds.some(sound => sound.sound === 'rocket-impact'))
  assert.deepEqual(retimeAudioScore([{ atMs: 50, tag: 'event', kind: 'sound', cue: { sound: 'paper-land' } }], 500), [])
  audio.close()
})

test('a discarded StrictMode factory has no visibility subscription or audio context', () => {
  const visible = visibility(); let contexts = 0
  createCipherAudio({ createRuntime: () => { contexts++; return fakeRuntime() }, visibility: visible })
  assert.equal(contexts, 0); assert.equal(visible.listeners.size, 0)
})

for (const action of ['stopPresentation', 'close']) test(`${action} invalidates a deferred unlock and queued initial sound`, async () => {
  const runtime = fakeRuntime(true)
  const audio = createCipherAudio({ createRuntime: () => runtime, visibility: null })
  const unlocked = audio.unlock(); audio.startSpin(); audio[action]()
  runtime.resolve(); await unlocked; await Promise.resolve()
  assert.equal(runtime.sounds.length, 0); assert.equal(runtime.music, false)
  audio.close()
})

test('StrictMode-style cleanup can reopen explicitly without reviving the old pending runtime', async () => {
  const oldRuntime = fakeRuntime(true), newRuntime = fakeRuntime(true), visible = visibility()
  const queue = [oldRuntime, newRuntime]
  const audio = createCipherAudio({ createRuntime: () => queue.shift(), visibility: visible })
  const oldUnlock = audio.unlock(); audio.startSpin(); audio.close()
  assert.equal(visible.listeners.size, 0)
  const newUnlock = audio.unlock(); audio.playSound('paper-flick')
  assert.equal(visible.listeners.size, 1)
  oldRuntime.resolve(); await oldUnlock; await Promise.resolve()
  assert.equal(oldRuntime.sounds.length, 0); assert.equal(newRuntime.sounds.length, 0)
  newRuntime.resolve(); await newUnlock; await Promise.resolve()
  assert.deepEqual(newRuntime.sounds.map(sound => sound.sound), ['paper-flick'])
  audio.close(); assert.equal(visible.listeners.size, 0)
})

test('source outro loop starts before the visual lead, without duck, and skipping ends once', async () => {
  const { audio, time, runtime } = await setup()
  audio.startOutro()
  assert.equal(runtime.sounds.find(sound => sound.sound === 'outro-count').durationMs, TOTAL_WIN_TIMING.leadMs + TOTAL_WIN_TIMING.countMs)
  assert.ok(!runtime.ducks.includes(true))
  audio.finishWinCounter(); audio.finishWinCounter(); time.advance(10_000)
  assert.equal(runtime.sounds.filter(sound => sound.sound === 'outro-end').length, 1)
  assert.equal(time.pending, 0); audio.close()
})

test('a zero-cent summary has an exit transition without a count loop or end award', async () => {
  const { audio, time, runtime } = await setup()
  audio.startOutro(0); audio.finishWinCounter(); time.advance(10_000)
  assert.deepEqual(runtime.sounds.map(sound => sound.sound), ['transition'])
  audio.close()
})

test('outro dismissal owns the exit trigger while its authoritative end event is silent', async () => {
  assert.deepEqual(cabinetAudioScore(event('bonus-ended', { amountCents: 100 }), plan()), [])
  const { audio, time, runtime } = await setup()
  audio.startOutro(0); audio.dismissWin(); audio.dismissWin(); time.advance(10_000)
  assert.equal(runtime.sounds.filter(sound => sound.sound === 'bonus-trigger').length, 1)
  audio.close()
})

test('retiming a finite loop preserves its remaining hold and offset instead of making it infinite', () => {
  const score = [{ atMs: 100, tag: 'counter', kind: 'sound', cue: { sound: 'win-count', loop: true, durationMs: 1_000, releaseMs: 200 } }]
  const remaining = retimeAudioScore(score, 700)
  assert.equal(remaining[0].cue.durationMs, 400); assert.equal(remaining[0].cue.offsetMs, 600)
  assert.deepEqual(retimeAudioScore(score, 1_200), [])
})

test('dismiss before the banner starts cancels delayed counter, tiers, music and duck', async () => {
  const { audio, time, runtime } = await setup()
  const win = event('win-evaluated', { amountCents: 5_000, positions: [{ reel: 0, row: 0 }] })
  const money = buildCabinetWinPlan(win, { wagerCents: 100 })
  audio.cue(win, plan({ win: money })); audio.dismissWin(); time.advance(30_000)
  assert.deepEqual(runtime.sounds.map(sound => sound.sound), ['way-pay'])
  assert.ok(!runtime.ducks.includes(true)); audio.close()
})

test('skipping a manual win count settles its final tier once and keeps the win mix until dismissal', async () => {
  const { audio, time, runtime } = await setup()
  const win = event('win-evaluated', { amountCents: 10_000, positions: [{ reel: 0, row: 0 }] })
  const money = buildCabinetWinPlan(win, { wagerCents: 100 })
  audio.cue(win, plan({ win: money })); time.advance(money.banner.atMs + 20)
  audio.finishWinCounter(); audio.finishWinCounter(); time.advance(30_000)
  assert.equal(runtime.sounds.filter(sound => sound.sound === 'win-end').length, 1)
  assert.equal(runtime.sounds.filter(sound => sound.sound === 'tier-epic').length, 1)
  assert.ok(!runtime.sounds.some(sound => sound.sound === 'tier-mega'))
  const music = runtime.sounds.find(sound => sound.sound === 'win-music')
  assert.equal(music.loop, true); assert.equal(music.stopped, false)
  assert.equal(runtime.ducks.at(-1), true)
  assert.ok(!runtime.sounds.some(sound => sound.sound === 'win-music-end'))
  audio.dismissWin(); assert.equal(music.fadingMs, 300); assert.equal(runtime.ducks.at(-1), false)
  assert.equal(runtime.sounds.filter(sound => sound.sound === 'win-music-end').length, 1)
  audio.close(); assert.equal(music.stopped, true)
})

test('natural count completion followed by a component callback does not double-play the end', async () => {
  const { audio, time, runtime } = await setup()
  const win = event('win-evaluated', { amountCents: 1_500, positions: [{ reel: 0, row: 0 }] })
  const money = buildCabinetWinPlan(win, { wagerCents: 100 })
  audio.cue(win, plan({ win: money })); time.advance(money.banner.atMs + money.banner.countUpMs)
  audio.finishWinCounter(); audio.dismissWin()
  assert.equal(runtime.sounds.filter(sound => sound.sound === 'win-end').length, 1)
  assert.equal(runtime.sounds.filter(sound => sound.sound === 'win-music-end').length, 1)
  audio.close()
})

test('skipping while unlock is pending cannot start a late counter/music phrase', async () => {
  const runtime = fakeRuntime(true), time = clock()
  const audio = createCipherAudio({ createRuntime: () => runtime, timers: time.timers, visibility: null })
  const unlocked = audio.unlock(); audio.startOutro(); audio.finishWinCounter()
  runtime.resolve(); await unlocked; await Promise.resolve(); time.advance(20_000)
  assert.equal(runtime.sounds.length, 0); audio.close()
})

test('the explicit procedural fallback schedules finite parameters and is stoppable', () => {
  const values = [], sources = []
  const parameter = value => ({ value, setValueAtTime(v, at) { values.push([v, at]); this.value = v }, exponentialRampToValueAtTime(v, at) { values.push([v, at]); this.value = v }, linearRampToValueAtTime(v, at) { values.push([v, at]); this.value = v }, setTargetAtTime(v, at, constant) { values.push([v, at, constant]); this.value = v }, cancelScheduledValues() {} })
  const node = extra => ({ connect() {}, disconnect() { this.disconnected = true }, ...extra })
  const source = extra => { const result = node({ frequency: parameter(440), start(at = 0) { values.push([at]) }, stop(at = 0) { values.push([at]); this.stopped = true }, ...extra }); sources.push(result); return result }
  const context = {
    state: 'running', currentTime: 10, sampleRate: 8_000, destination: node(), resume: async () => {}, close: async () => {},
    createGain: () => node({ gain: parameter(1) }), createStereoPanner: () => node({ pan: parameter(0) }),
    createOscillator: () => source(), createBufferSource: () => source(),
    createBiquadFilter: () => node({ frequency: parameter(440), Q: parameter(1) }),
    createDynamicsCompressor: () => node({ threshold: parameter(0), knee: parameter(0), ratio: parameter(0), attack: parameter(0), release: parameter(0) }),
    createBuffer: (channels, length) => ({ getChannelData: () => new Float32Array(length) }),
  }
  const runtime = createWebAudioRuntime(context)
  assert.equal(new Set(CIPHER_SOUNDS).size, CIPHER_SOUNDS.length)
  for (const sound of CIPHER_SOUNDS) { const stop = runtime.play({ sound, durationMs: 800 }); assert.equal(typeof stop, 'function'); stop() }
  runtime.setMode('base'); runtime.setMode('bonus'); runtime.duck(true); runtime.stopMusic(); runtime.close()
  assert.ok(values.flat().every(Number.isFinite)); assert.ok(sources.every(source => source.stopped && source.disconnected))
})

test('reel audio uses the persistent request origin rather than replaying elapsed network time', async () => {
  const { audio, time, runtime } = await setup()
  time.advance(3_000)
  audio.cue(event('reels-settled'), plan({ clockOriginMs: 0, reelLandings: [{ reel: 0, atMs: 3_500 }, { reel: 1, atMs: 3_735 }] }))
  assert.equal(runtime.sounds.length, 0)
  time.advance(499); assert.equal(runtime.sounds.length, 0)
  time.advance(1); assert.equal(runtime.sounds.length, 1); assert.equal(runtime.sounds[0].reel, 0)
  time.advance(235); assert.equal(runtime.sounds.length, 2); assert.equal(runtime.sounds[1].reel, 1)
  audio.close()
})
