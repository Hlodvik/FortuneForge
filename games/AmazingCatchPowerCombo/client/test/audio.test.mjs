import test from 'node:test';
import assert from 'node:assert/strict';
import {createAudio} from '../src/audio.mjs';

class Parameter {value=1;setValueAtTime(v){this.value=v}linearRampToValueAtTime(v){this.value=v}cancelScheduledValues(){}}
class Node {gain=new Parameter();detune=new Parameter();pan=new Parameter();connect(target){this.connectedTo=target}disconnect(){}start(){this.started=true}stop(){this.onended?.()}}
class Context {static last;constructor(){Context.last=this}currentTime=0;state='running';destination={};sources=[];gains=[];createGain(){const n=new Node();this.gains.push(n);return n}createBufferSource(){const n=new Node();this.sources.push(n);return n}createStereoPanner(){return new Node()}decodeAudioData(){return Promise.resolve({duration:2})}resume(){return Promise.resolve()}close(){this.state='closed'}}
const settings={soundSettings:{spin:{triggerEvent:['start'],stopEvent:['end'],sound:'nativeSpin',loop:true,volume:0.3,type:'sfx'},land:{triggerEvent:['land'],sound:'nativeLand',volume:0.5,type:'sfx'}}};
const manifest={sounds:{nativeSpin:{url:'/native/spin.opus'},nativeLand:{url:'/native/land.opus'}}};

test('loading is deferred until audio unlock and starts only authored event mappings',async()=>{
  const urls=[];const a=createAudio(manifest,{soundSettings:settings,AudioContextClass:Context,fetchImpl:async url=>{urls.push(url);return {ok:true,arrayBuffer:async()=>new ArrayBuffer(0)}}});
  await a.dispatch('start');assert.equal(urls.length,0);
  await a.unlock();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(urls,['/native/spin.opus']);assert.equal(a.activeCount,1);
  await a.dispatch('end');assert.equal(a.activeCount,0);a.destroy();
});
test('stop events invalidate pending decodes so stale loops cannot restart',async()=>{
  let release;const pending=new Promise(resolve=>release=resolve);
  const a=createAudio(manifest,{soundSettings:settings,AudioContextClass:Context,fetchImpl:async()=>{await pending;return {ok:true,arrayBuffer:async()=>new ArrayBuffer(0)}}});
  await a.unlock();const loading=a.dispatch('start');await a.dispatch('end');release();await loading;assert.equal(a.activeCount,0);a.destroy();
});
test('a desired native loop resumes once when unmuted during pending decode',async()=>{
  let release;const pending=new Promise(resolve=>release=resolve);
  const a=createAudio(manifest,{soundSettings:settings,AudioContextClass:Context,fetchImpl:async()=>{await pending;return {ok:true,arrayBuffer:async()=>new ArrayBuffer(0)}}});
  await a.unlock();const loading=a.dispatch('start');a.setEnabled(false);a.setEnabled(true);await new Promise(resolve=>setImmediate(resolve));release();await loading;await new Promise(resolve=>setImmediate(resolve));assert.equal(a.activeCount,1);a.destroy();
});
test('destroy cancels pending effects and reports no unhandled decoding rejection',async()=>{
  let release;const pending=new Promise(resolve=>release=resolve),errors=[];
  const a=createAudio(manifest,{soundSettings:settings,AudioContextClass:Context,onError:e=>errors.push(e),fetchImpl:async()=>{await pending;throw Error('cancelled')}});
  await a.unlock();const loading=a.dispatch('land');a.destroy();release();await loading;assert.equal(a.activeCount,0);assert.deepEqual(errors,[]);
});
test('captured ambience and sfx route through independent music and effects buses',async()=>{
  const nativeSettings={soundSettings:{...settings.soundSettings,music:{triggerEvent:['music'],sound:'nativeMusic',loop:true,volume:0.7,type:'ambience'}}};
  const a=createAudio({...manifest,sounds:{...manifest.sounds,nativeMusic:{url:'/native/music.opus'}}},{soundSettings:nativeSettings,AudioContextClass:Context,fetchImpl:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(0)})});
  await a.unlock();const ctx=Context.last;await a.dispatch('music');await a.dispatch('land');
  assert.equal(ctx.sources[0].connectedTo.connectedTo,ctx.gains[1]);assert.equal(ctx.sources[1].connectedTo.connectedTo,ctx.gains[2]);
  a.setMusicEnabled(false);assert.equal(ctx.gains[1].gain.value,0);assert.equal(ctx.gains[2].gain.value,1);
  a.setEffectsEnabled(false);const before=ctx.sources.length;await a.dispatch('land');assert.equal(ctx.sources.length,before);
  a.setMusicEnabled(true);await new Promise(resolve=>setImmediate(resolve));assert.equal(ctx.gains[1].gain.value,1);assert.equal(ctx.gains[2].gain.value,0);
  a.setEnabled(false);a.setEnabled(true);await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(a.categories,{music:true,effects:false});a.destroy();assert.equal(a.activeCount,0);
});
test('unknown audio category fails rather than silently treating a recording as music',()=>{
  assert.throws(()=>createAudio(manifest,{soundSettings:{soundSettings:{bad:{sound:'nativeLand',type:'other'}}}}),/Unsupported captured audio category/);
});
test('recovery reset clears old desired loops while preserving category preferences',async()=>{
  const a=createAudio(manifest,{soundSettings:settings,AudioContextClass:Context,fetchImpl:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(0)})});
  await a.unlock();await a.dispatch('start');assert.equal(a.activeCount,1);a.setMusicEnabled(false);a.reset();assert.equal(a.activeCount,0);await a.unlock();assert.equal(a.activeCount,0);assert.deepEqual(a.categories,{music:false,effects:true});a.destroy();
});
