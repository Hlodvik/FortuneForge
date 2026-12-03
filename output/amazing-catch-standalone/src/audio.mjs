export class AudioBank {
  constructor(sounds) {
    this.sounds = sounds;
    this.context = null;
    this.master = null;
    this.enabled = true;
    this.buffers = new Map();
    this.loops = new Map();
    this.active = new Set();
    this.scene = 'base';
  }

  async unlock() {
    if (!this.context) {
      const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioContext) return;
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.gain.value = this.enabled ? 0.65 : 0;
      this.master.connect(this.context.destination);
    }
    if (this.context.state === 'suspended') await this.context.resume();
    await this.ambience(this.scene);
  }

  async buffer(name) {
    if (!this.sounds[name] || !this.context) return null;
    if (!this.buffers.has(name)) {
      this.buffers.set(name, fetch(this.sounds[name].url).then(response => {
        if (!response.ok) throw new Error(`Missing game sound: ${name}`);
        return response.arrayBuffer();
      }).then(bytes => this.context.decodeAudioData(bytes)).catch(error => {
        this.buffers.delete(name);
        console.warn(error.message);
        return null;
      }));
    }
    return this.buffers.get(name);
  }

  async play(name, { loop = false, volume = 0.65, delay = 0, pitch = 0 } = {}) {
    if (!this.enabled || !this.context || loop && this.loops.has(name)) return null;
    const buffer = await this.buffer(name);
    if (!buffer || !this.enabled || !this.context || loop && this.loops.has(name)) return null;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = buffer;
    source.loop = loop;
    source.detune.value = pitch;
    gain.gain.value = volume;
    source.connect(gain);
    gain.connect(this.master);
    const handle = { source, gain, name };
    this.active.add(handle);
    if (loop) this.loops.set(name, handle);
    source.onended = () => {
      this.active.delete(handle);
      if (this.loops.get(name) === handle) this.loops.delete(name);
      source.disconnect(); gain.disconnect();
    };
    source.start(this.context.currentTime + delay);
    return handle;
  }

  stop(name, fade = 0.2) {
    if (!this.context) return;
    for (const handle of this.active) {
      if (handle.name !== name) continue;
      const now = this.context.currentTime;
      handle.gain.gain.cancelScheduledValues(now);
      handle.gain.gain.setValueAtTime(handle.gain.gain.value, now);
      handle.gain.gain.linearRampToValueAtTime(0, now + fade);
      try { handle.source.stop(now + fade + 0.01); } catch { /* Already ended. */ }
      if (this.loops.get(name) === handle) this.loops.delete(name);
    }
  }

  async ambience(scene) {
    this.scene = scene;
    const next = scene === 'free' ? 'freespinAmbience1' : scene === 'wheel' ? 'jackpotAmbience1' : 'mainAmbience';
    for (const name of ['mainAmbience', 'freespinAmbience1', 'jackpotAmbience1'])
      if (name !== next) this.stop(name, 0.6);
    await this.play(next, { loop: true, volume: scene === 'base' ? 0.4 : 0.6, pitch: -500 });
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (this.context) this.master.gain.setTargetAtTime(enabled ? 0.65 : 0, this.context.currentTime, 0.04);
    if (enabled) void this.ambience(this.scene);
  }

  destroy() {
    for (const handle of this.active) { try { handle.source.stop(); } catch { /* Already ended. */ } }
    this.active.clear(); this.loops.clear(); this.buffers.clear();
    if (this.context) void this.context.close();
    this.context = null;
  }
}
