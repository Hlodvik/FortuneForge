import test from 'node:test';
import assert from 'node:assert/strict';
import {createReelRing,cosmeticStripSymbol,SPIN_PRESENTATION,TURBO_ANIMATION_RATE} from '../src/spin-motion.mjs';

test('cosmetic filler cycles the native bitmap bank deterministically',()=>{
  const symbols=Array.from({length:16},(_,i)=>cosmeticStripSymbol(2,4,i));
  assert.equal(new Set(symbols).size,16);assert.deepEqual(symbols,Array.from({length:16},(_,i)=>cosmeticStripSymbol(2,4,i+16)));
  assert.deepEqual([...symbols].sort((a,b)=>a-b),[1,2,3,4,5,6,7,8,9,10,11,12,20,21,22,30]);
});

test('normal pacing is shorter and slower while fast cadence retains its existing scaling',()=>{
  const normal=SPIN_PRESENTATION.normal,fast=SPIN_PRESENTATION.fast;
  assert.equal(normal.symbolsPerSecond,10);assert.equal(normal.minimumMs+5*normal.stopSpacingMs+normal.settleMs,1380);
  assert.equal(fast.symbolsPerSecond,20);assert.equal((fast.minimumMs+5*fast.stopSpacingMs+fast.settleMs)*TURBO_ANIMATION_RATE,345);
});

test('only an offscreen guard holder recycles while all other holders continue forward',()=>{
  for(const rows of [4,6]){
    const ring=createReelRing(rows),ids=Array.from({length:ring.slots},(_,i)=>i);
    assert.ok(ring.guards>=2);assert.equal(ring.slots%rows,0);ring.advance(159);
    const before=new Map(ids.map((id,i)=>[id,ring.position(i)])),last=ids.at(-1);
    const wraps=ring.advance(2);assert.equal(wraps,1);for(let i=0;i<wraps;i++)ids.unshift(ids.pop());
    for(let i=0;i<ids.length;i++){const id=ids[i],delta=ring.position(i)-before.get(id);assert.equal(delta,id===last?2-ring.slots*160:2);}
    assert.ok(before.get(last)>rows*80);assert.ok(ring.position(0)<-rows*80);assert.equal(ring.recycled,1);assert.equal(ring.distance,161);
  }
});

test('large frame steps retain complete coverage and fixed native symbol spacing',()=>{
  const ring=createReelRing(6);
  for(const delta of [0,16,256,1440,3]){
    ring.advance(delta);const positions=Array.from({length:ring.slots},(_,i)=>ring.position(i));
    assert.ok(ring.offset>=0&&ring.offset<160);assert.ok(positions[0]<-480);assert.ok(positions.at(-1)>480);
    for(let i=1;i<positions.length;i++)assert.equal(positions[i]-positions[i-1],160);
  }
  assert.throws(()=>ring.advance(-1));assert.throws(()=>createReelRing(5));
});
