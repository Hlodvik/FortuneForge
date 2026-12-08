const sample = (value, random, fallback = 0) => Array.isArray(value) ? value[0] + (value[1]-value[0])*random() : Number.isFinite(value) ? value : fallback;
export const AUDIO_CATEGORIES=Object.freeze({ambience:'music',sfx:'effects'});

/** Original recordings and their captured event settings; this module never creates sound. */
export function createAudio(mediaManifest, {soundSettings, fetchImpl = globalThis.fetch, AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext, random = Math.random, onError = () => {}} = {}) {
  const settings = soundSettings?.soundSettings ?? {};
  for(const [id,config] of Object.entries(settings))if(!Object.hasOwn(AUDIO_CATEGORIES,config.type))throw new TypeError(`Unsupported captured audio category ${id}/${config.type}`);
  const buffers = new Map(), active = new Set(), epochs = new Map(), loops = new Set(), lastStarted = new Map(),pendingStarts=new Map();
  const abort = new AbortController();
  let context, master, enabled = true, destroyed = false, generation = 0;
  const categoryEnabled={music:true,effects:true},buses={};
  const epoch = id => epochs.get(id) ?? 0;
  const report = error => { if (!destroyed && error?.name !== 'AbortError') onError(error); };
  const sourceUrl = id => {const value = mediaManifest.sounds?.[id];return typeof value === 'string' ? value : value?.url};

  async function buffer(id) {
    if (!buffers.has(id)) {
      const url = sourceUrl(id);
      if (!url) throw new Error(`Original sound is missing: ${id}`);
      const pending = (async () => {
        const response = await fetchImpl(url, {signal:abort.signal});
        if (!response.ok) throw new Error(`Unable to load original sound ${id}: ${response.status}`);
        return context.decodeAudioData(await response.arrayBuffer());
      })();
      buffers.set(id, pending);
      pending.catch(() => { if (buffers.get(id) === pending) buffers.delete(id); });
    }
    return buffers.get(id);
  }

  function stop(id, fadeOverride) {
    epochs.set(id,epoch(id)+1);
    pendingStarts.delete(id);
    for (const voice of [...active]) if (voice.id === id || voice.sound === id) {
      voice.ended = true;
      const fade = fadeOverride ?? voice.config.fadeOut ?? 0;
      const now = context.currentTime;
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
      voice.gain.gain.linearRampToValueAtTime(0,now+fade);
      try { voice.source.stop(now+fade+0.005); } catch {}
      active.delete(voice);
    }
  }

  function duck(config, duration) {
    if (!config.duck || !context) return;
    const now = context.currentTime;
    for (const [id, envelope] of Object.entries(config.duck)) for (const voice of active) if (voice.sound === id) {
      const gain = voice.gain.gain, attack = envelope.attack ?? 0;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(voice.volume*(envelope.value ?? 0),now+attack);
      const hold = envelope.duration ?? (Number.isFinite(duration) ? duration : 0);
      gain.linearRampToValueAtTime(voice.volume*(envelope.value ?? 0),now+attack+hold);
      gain.linearRampToValueAtTime(voice.volume,now+attack+hold+(envelope.release ?? 0.5));
    }
  }

  async function start(id, config) {
    if (config.loop) loops.add(id);
    const category=AUDIO_CATEGORIES[config.type];
    if (!context || !enabled || !categoryEnabled[category] || destroyed) return false;
    const token = generation, keyEpoch = epoch(id), now = context.currentTime;
    if ((config.allowOnlyOne || config.loop) && ([...active].some(v => v.id === id)||pendingStarts.has(id))) return false;
    if (now-(lastStarted.get(id) ?? -Infinity) < (config.allowOnlyOneUntilTime ?? 0)) return false;
    lastStarted.set(id,now);
    const pendingKey={token,keyEpoch};pendingStarts.set(id,pendingKey);
    try {
      const decoded = await buffer(config.sound);
      if (destroyed || token !== generation || keyEpoch !== epoch(id) || !enabled || !categoryEnabled[category]) return false;
      const source = context.createBufferSource(), gain = context.createGain();
      source.buffer = decoded;
      source.loop = !!config.loop;
      source.detune.value = sample(config.pitch,random);
      const volume = sample(config.volume,random,1)*(config.masterVolume ?? 1);
      const at = context.currentTime+(config.delayStart ?? 0);
      gain.gain.setValueAtTime(config.fadeIn ? 0 : volume,at);
      if (config.fadeIn) gain.gain.linearRampToValueAtTime(volume,at+config.fadeIn);
      source.connect(gain);
      if (context.createStereoPanner && config.pan !== undefined) {
        const pan = context.createStereoPanner();pan.pan.value=sample(config.pan,random);gain.connect(pan);pan.connect(buses[category]);
      } else gain.connect(buses[category]);
      const follow = [...active].find(v => v.sound === config.followSound);
      const offset = follow && decoded.duration ? Math.max(0,at-follow.startedAt)%decoded.duration : 0;
      const voice = {id,sound:config.sound,category,source,gain,volume,startedAt:at-offset,config,ended:false};
      active.add(voice);
      source.onended = () => { active.delete(voice);source.disconnect();gain.disconnect(); };
      duck(config,config.loop ? undefined : decoded.duration);
      source.start(at,offset);
      return true;
    } catch (error) { report(error);return false; } finally {if(pendingStarts.get(id)===pendingKey)pendingStarts.delete(id);}
  }

  function dispatch(event) {
    if (destroyed) return Promise.resolve([]);
    for (const [id, config] of Object.entries(settings)) if (config.stopEvent?.includes(event)) { loops.delete(id);stop(id); }
    const tasks = [];
    for (const [id, config] of Object.entries(settings)) if (config.triggerEvent?.includes(event)) {
      for (const target of config.stopList ?? []) {
        for(const [key,value] of Object.entries(settings)) if(key===target || value.sound===target){loops.delete(key);stop(key);}
      }
      tasks.push(start(id,config));
    }
    return Promise.all(tasks);
  }

  async function unlock() {
    if (destroyed || !enabled || !AudioContextClass) return false;
    if (!context) {context=new AudioContextClass();master=context.createGain();master.connect(context.destination);for(const category of ['music','effects']){buses[category]=context.createGain();buses[category].gain.value=categoryEnabled[category]?1:0;buses[category].connect(master)}}
    try {await context.resume();} catch(error) {report(error);return false;}
    for (const id of loops) void start(id,settings[id]);
    return context.state === 'running';
  }
  function setEnabled(value) {
    if(enabled===!!value)return;
    enabled=!!value;
    if (!enabled) {generation++;pendingStarts.clear();for(const voice of [...active])stop(voice.id,0.05);}
    else void unlock();
  }
  function setCategoryEnabled(category,value){
    if(categoryEnabled[category]===!!value)return;
    categoryEnabled[category]=!!value;
    if(context)buses[category].gain.setValueAtTime(value?1:0,context.currentTime);
    if(value&&enabled)void unlock();
  }
  function reset(){generation++;loops.clear();pendingStarts.clear();lastStarted.clear();for(const voice of [...active])stop(voice.id,0);}
  function destroy() {
    if(destroyed)return;
    destroyed=true;generation++;abort.abort();loops.clear();
    for(const voice of [...active])stop(voice.id,0);
    buffers.clear();void context?.close();
  }
  return {dispatch,unlock,setEnabled,setMusicEnabled:value=>setCategoryEnabled('music',value),setEffectsEnabled:value=>setCategoryEnabled('effects',value),reset,destroy,stop,get enabled(){return enabled},get categories(){return {...categoryEnabled}},get activeCount(){return active.size},get activeLoops(){return [...active].filter(voice=>voice.config.loop).map(({id,startedAt})=>({id,startedAt}))}};
}
