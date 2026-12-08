import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioBank } from '../src/audio.mjs';

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
class Parameter {
  value = 0;
  events = [];
  setValueAtTime(value, time) { this.value = value; this.events.push(['set', value, time]); }
  linearRampToValueAtTime(value, time) { this.value = value; this.events.push(['ramp', value, time]); }
  setTargetAtTime(value, time, constant) { this.value = value; this.events.push(['target', value, time, constant]); }
  cancelScheduledValues(time) { this.events.push(['cancel', time]); }
}
class Context {
  currentTime = 10;
  state = 'running';
  destination = {};
  sources = [];
  createGain() { return { gain: new Parameter(), connect() {}, disconnect() {} }; }
  createBufferSource() {
    const source = { detune: new Parameter(), connect() {}, disconnect() {}, starts: [], stops: [],
      start(...arguments_) { this.starts.push(arguments_); }, stop(...arguments_) { this.stops.push(arguments_); } };
    this.sources.push(source);
    return source;
  }
  async decodeAudioData() { return { duration: 12 }; }
  async close() { this.state = 'closed'; }
}
const sounds = Object.fromEntries(['mainAmbience', 'reelSpin', 'countUpLoop', 'countUpEnd', 'transfer',
  'collectSymCollect', 'freespinAmbience', 'freespinAmbience1', 'freespinAmbience2', 'freespinAmbience3',
  'freespinAmbience4', 'freespinAmbience5'].map(name => [name, { url: `/${name}.ogg` }]));
const response = { ok: true, arrayBuffer: async () => new ArrayBuffer(1) };
function bankWith(fetchResource = async () => response) {
  const context = new Context();
  const bank = new AudioBank(sounds, { contextFactory: () => context, fetchResource });
  bank.context = context;
  bank.master = context.createGain();
  return { bank, context };
}

test('stopping a native loop before its response arrives prevents late playback', async () => {
  const loading = deferred();
  const { bank, context } = bankWith(() => loading.promise);
  const pending = bank.play('spinStart');
  bank.stop('reelSpin');
  loading.resolve(response);
  await pending;
  assert.equal(context.sources.length, 0);
  assert.equal(bank.loops.size, 0);
  bank.destroy();
});

test('concurrent native loop requests share one pending voice and one recording fetch', async () => {
  const loading = deferred();
  let requests = 0;
  const { bank, context } = bankWith(() => { requests++; return loading.promise; });
  const first = bank.play('spinStart');
  const second = bank.play('spinStart');
  loading.resolve(response);
  await Promise.all([first, second]);
  assert.equal(requests, 1);
  assert.equal(context.sources.length, 1);
  assert.equal(bank.loops.get('reelSpin').source.loop, true);
  assert.equal(context.sources[0].gain, undefined);
  bank.destroy();
});

test('native Collect event plays both the impact and delayed transfer layers', async () => {
  const { bank } = bankWith();
  await bank.play('collectSymCollect');
  const handles = [...bank.active].sort((a, b) => a.name.localeCompare(b.name));
  assert.deepEqual(handles.map(handle => handle.name), ['collectSymCollect', 'transfer']);
  assert.equal(handles[0].startAt, 10);
  assert.equal(handles[1].startAt, 10.6);
  assert.equal(handles[0].volume, .5);
  assert.equal(handles[1].volume, .7);
  bank.destroy();
});

test('native count-end event stops its looping count track including pending loads', async () => {
  const loading = deferred();
  const { bank, context } = bankWith(url => url.includes('countUpLoop') ? loading.promise : Promise.resolve(response));
  const pending = bank.play('FREE_SPINS_COUNT_UP_START');
  await bank.play('FREE_SPINS_COUNT_UP_END');
  loading.resolve(response);
  await pending;
  assert.deepEqual([...bank.active].map(handle => handle.name), ['countUpEnd']);
  assert.equal(context.sources.length, 1);
  bank.destroy();
});

test('free-spin ambience layers follow the active level and base music can restart during a fade', async () => {
  const { bank } = bankWith();
  await bank.ambience('base');
  await bank.ambience('free', 3);
  assert.deepEqual([...bank.loops.keys()].sort(), ['freespinAmbience', 'freespinAmbience4']);
  await bank.ambience('base');
  assert.deepEqual([...bank.loops.keys()], ['mainAmbience']);
  bank.destroy();
});

test('destroy and mute invalidate pending audio generations', async () => {
  for (const action of ['destroy', 'mute']) {
    const loading = deferred();
    const { bank, context } = bankWith(() => loading.promise);
    const pending = bank.play('spinStart');
    if (action === 'destroy') bank.destroy(); else bank.setEnabled(false);
    loading.resolve(response);
    await pending;
    assert.equal(context.sources.length, 0);
    if (action === 'mute') bank.destroy();
  }
});
