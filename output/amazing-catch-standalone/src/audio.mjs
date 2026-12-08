import nativeRoles from './audio-roles.json' with { type: 'json' };

const middle = (value, fallback) => Array.isArray(value) ? (value[0] + value[1]) / 2 : value ?? fallback;
const MUSIC = ['mainAmbience', 'freespinAmbience', ...[1, 2, 3, 4, 5].map(level => `freespinAmbience${level}`),
  'freespinIntro', 'freespinOutro', 'jackpotAmbience1', 'jackpotAmbience2'];

export class AudioBank {
  constructor(sounds, { contextFactory, fetchResource = (...args) => fetch(...args) } = {}) {
    this.sounds = sounds;
    this.contextFactory = contextFactory ?? (() => {
      const Constructor = globalThis.AudioContext || globalThis.webkitAudioContext;
      return Constructor ? new Constructor() : null;
    });
    this.fetchResource = fetchResource;
    this.context = null;
    this.master = null;
    this.enabled = true;
    this.buffers = new Map();
    this.loops = new Map();
    this.active = new Set();
    this.pending = new Map();
    this.versions = new Map();
    this.lastStarted = new Map();
    this.generation = 0;
    this.scene = 'base';
    this.level = 0;
    this.destroyed = false;
  }

  async unlock() {
    if (this.destroyed) return;
    if (!this.context) {
      this.context = this.contextFactory();
      if (!this.context) return;
      this.master = this.context.createGain();
      this.master.gain.value = this.enabled ? .65 : 0;
      this.master.connect(this.context.destination);
    }
    if (this.context.state === 'suspended') await this.context.resume();
    if (!this.destroyed) await this.ambience(this.scene, this.level);
  }

  async buffer(name) {
    if (!this.sounds[name] || !this.context || this.destroyed) return null;
    if (!this.buffers.has(name)) {
      const context = this.context;
      const loading = this.fetchResource(this.sounds[name].url).then(response => {
        if (!response.ok) throw new Error(`Missing game sound: ${name}`);
        return response.arrayBuffer();
      }).then(bytes => context.decodeAudioData(bytes)).catch(error => {
        if (this.buffers.get(name) === loading) this.buffers.delete(name);
        if (!this.destroyed) console.warn(error.message);
        return null;
      });
      this.buffers.set(name, loading);
    }
    return this.buffers.get(name);
  }

  // Native events can start multiple authored layers, for example Collect and
  // its delayed transfer. Recording IDs are also accepted for explicit cues.
  async play(event, options = {}) {
    if (!this.enabled || !this.context || this.destroyed) return null;
    for (const role of Object.values(nativeRoles))
      if (role.stopEvent?.includes(event)) this.stop(role.sound, role.fadeOut ?? .2);
    let roles = Object.values(nativeRoles).filter(role => role.triggerEvent?.includes(event));
    if (!roles.length) roles = Object.values(nativeRoles).filter(role => role.sound === event).slice(0, 1);
    if (!roles.length && this.sounds[event]) roles = [{ sound: event }];
    const handles = await Promise.all(roles.map(role => this.start(role, options)));
    return handles.length === 1 ? handles[0] : handles;
  }

  async start(role, overrides = {}) {
    const name = role?.sound;
    const context = this.context;
    if (!name || !this.sounds[name] || !this.enabled || !context || this.destroyed) return null;
    const loop = overrides.loop ?? role.loop ?? role.type === 'ambience';
    const unique = loop || role.allowOnlyOne;
    if (unique && (this.loops.has(name) || this.pending.has(name)
      || [...this.active].some(handle => handle.name === name && !handle.stopping))) return null;
    const now = context.currentTime;
    if (role.allowOnlyOneUntilTime && now - (this.lastStarted.get(name) ?? -Infinity) < role.allowOnlyOneUntilTime) return null;
    const generation = this.generation;
    const version = this.versions.get(name) ?? 0;
    const reservation = Symbol(name);
    if (unique) this.pending.set(name, reservation);
    for (const stopped of role.stopList ?? []) this.stop(stopped, role.fadeOut ?? .2);
    try {
      const buffer = await this.buffer(name);
      if (!buffer || this.destroyed || !this.enabled || context !== this.context
        || generation !== this.generation || version !== (this.versions.get(name) ?? 0)) return null;
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      source.loop = loop;
      source.detune.value = overrides.pitch ?? middle(role.pitch, 0);
      const volume = overrides.volume ?? middle(role.volume, .65);
      const startAt = overrides.when ?? context.currentTime + (overrides.delay ?? role.delayStart ?? 0);
      const fadeIn = overrides.fadeIn ?? role.fadeIn ?? 0;
      gain.gain.setValueAtTime(fadeIn ? 0 : volume, context.currentTime);
      if (fadeIn) gain.gain.linearRampToValueAtTime(volume, startAt + fadeIn);
      source.connect(gain);
      gain.connect(this.master);
      const handle = { source, gain, name, volume, startAt, buffer, role, duckRevision: 0, releaseDucks: [] };
      this.active.add(handle);
      this.lastStarted.set(name, context.currentTime);
      if (loop) this.loops.set(name, handle);
      source.onended = () => this.release(handle);
      this.applyDucks(role.duck, handle);
      let offset = 0;
      if (loop && role.followSound) {
        const reference = this.loops.get(role.followSound);
        if (reference) offset = Math.max(0, startAt - reference.startAt) % buffer.duration;
      }
      source.start(startAt, offset);
      return handle;
    } finally {
      if (this.pending.get(name) === reservation) this.pending.delete(name);
    }
  }

  applyDucks(ducks, owner) {
    if (!ducks || !this.context) return;
    const now = this.context.currentTime;
    for (const [name, duck] of Object.entries(ducks)) for (const target of this.active) {
      if (target.name !== name || target === owner || target.stopping) continue;
      const revision = ++target.duckRevision;
      const parameter = target.gain.gain;
      parameter.cancelScheduledValues(now);
      parameter.setValueAtTime(parameter.value, now);
      const attackEnd = now + (duck.attack ?? 0);
      parameter.linearRampToValueAtTime(target.volume * duck.value, attackEnd);
      if (duck.duration !== undefined) {
        parameter.setValueAtTime(target.volume * duck.value, attackEnd + duck.duration);
        parameter.linearRampToValueAtTime(target.volume, attackEnd + duck.duration + (duck.release ?? .2));
      } else owner.releaseDucks.push(() => {
        if (target.duckRevision !== revision || !this.active.has(target) || !this.context) return;
        const time = this.context.currentTime;
        parameter.cancelScheduledValues(time);
        parameter.setValueAtTime(parameter.value, time);
        parameter.linearRampToValueAtTime(target.volume, time + (duck.release ?? .3));
      });
    }
  }

  release(handle) {
    if (!this.active.delete(handle)) return;
    if (this.loops.get(handle.name) === handle) this.loops.delete(handle.name);
    for (const release of handle.releaseDucks.splice(0)) release();
    handle.source.disconnect();
    handle.gain.disconnect();
  }

  stop(name, fade = .2) {
    // A stop invalidates pending fetch/decode work as well as active sources.
    this.versions.set(name, (this.versions.get(name) ?? 0) + 1);
    this.pending.delete(name);
    if (!this.context) return;
    for (const handle of this.active) {
      if (handle.name !== name || handle.stopping) continue;
      handle.stopping = true;
      const now = this.context.currentTime;
      handle.duckRevision++;
      handle.gain.gain.cancelScheduledValues(now);
      handle.gain.gain.setValueAtTime(handle.gain.gain.value, now);
      handle.gain.gain.linearRampToValueAtTime(0, now + fade);
      try { handle.source.stop(now + fade + .01); } catch { /* Already ended. */ }
      for (const release of handle.releaseDucks.splice(0)) release();
      if (this.loops.get(name) === handle) this.loops.delete(name);
    }
  }

  stopAll(fade = .1) {
    this.generation++;
    this.pending.clear();
    for (const name of new Set([...this.active].map(handle => handle.name))) this.stop(name, fade);
  }

  async ambience(scene, level = this.level) {
    this.scene = scene;
    this.level = Math.max(0, Math.min(4, Number.isInteger(level) ? level : 0));
    if (!this.context || !this.enabled || this.destroyed) return;
    const wanted = scene === 'free' ? ['freespinAmbience', `freespinAmbience${this.level + 1}`]
      : scene === 'wheel' ? ['jackpotAmbience1'] : ['mainAmbience'];
    for (const name of MUSIC) if (!wanted.includes(name)) this.stop(name, .6);
    const when = this.context.currentTime + .02;
    await Promise.all(wanted.map(name => {
      const role = Object.values(nativeRoles).find(candidate => candidate.sound === name);
      return this.start(role, { loop: true, when, fadeIn: .6 });
    }));
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) this.stopAll(.05);
    if (this.context && !this.destroyed) this.master.gain.setTargetAtTime(enabled ? .65 : 0, this.context.currentTime, .04);
    if (enabled) void this.ambience(this.scene, this.level);
  }

  destroy() {
    if (this.destroyed) return;
    this.stopAll(0);
    this.destroyed = true;
    for (const handle of [...this.active]) { try { handle.source.stop(); } catch { /* Already ended. */ } this.release(handle); }
    this.active.clear(); this.loops.clear(); this.buffers.clear();
    const context = this.context;
    this.context = null;
    if (context) void context.close();
  }
}
