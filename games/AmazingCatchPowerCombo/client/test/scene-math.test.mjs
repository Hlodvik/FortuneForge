import test from 'node:test';
import assert from 'node:assert/strict';
import {cellPosition,computeLayout,recoveryDisplayBoard,preBigWinTimeline,preBigWinOpacity,featureCombination,featureCardPositions,featureIntroPositions,symbolPresentation,classifyWin,formatMinor} from '../src/scene-math.mjs';

test('native reel centers retain 160-unit spacing and expand symmetrically',()=>{
  assert.deepEqual(cellPosition(0,0,4),{x:-400,y:-240});
  assert.deepEqual(cellPosition(5,5,6),{x:400,y:400});
  assert.throws(()=>cellPosition(6,0,4),RangeError);
  assert.throws(()=>cellPosition(0,4,4),RangeError);
});
test('native pre-big-win schedule preserves reel stagger, fade envelopes and four-second limit',()=>{
  const cells=[[0,0],[5,0]],cycles=preBigWinTimeline([cells]);assert.equal(cycles[0].duration,285);assert.ok(cycles.at(-1).start<4000);assert.ok(cycles.at(-1).start+cycles.at(-1).duration>=4000);
  const first=cycles[0];assert.equal(preBigWinOpacity(0,5,first),0);assert.equal(preBigWinOpacity(115,5,first),1);assert.equal(preBigWinOpacity(265,5,first),0);assert.deepEqual(cells,[[0,0],[5,0]]);assert.deepEqual(preBigWinTimeline([]),[]);
});
test('recovery projects the current grid without changing retained authoritative outcomes',()=>{
  const base=Array.from({length:6},()=>Array.from({length:4},(_,row)=>Object.freeze({symbol:row+3})));
  for(const column of base)Object.freeze(column);Object.freeze(base);
  const expanded=recoveryDisplayBoard(base,{active:['giantReels']});
  assert.deepEqual(expanded[0].map(cell=>cell.symbol),[3,3,4,5,6,6]);assert.equal(base[0].length,4);assert.notEqual(expanded[0],base[0]);
  const retained=Array.from({length:6},()=>Array.from({length:6},(_,row)=>Object.freeze({symbol:row+3})));
  for(const column of retained)Object.freeze(column);Object.freeze(retained);
  const contracted=recoveryDisplayBoard(retained,null);
  assert.deepEqual(contracted[0].map(cell=>cell.symbol),[4,5,6,7]);assert.equal(retained[0].length,6);
});
test('all seven combinations select their authored popup animation',()=>{
  const ids=['giantReels','multiCollect','cashReel'];
  const expected=['giant_reels','multi_collect','giant_reels_multi_collect','golden_reel','giant_reels_golden_reel','multi_collect_golden_reel','giant_reels_multi_collect_golden_reel'];
  for(let mask=1;mask<8;mask++)assert.equal(featureCombination(ids.filter((_,i)=>mask&(1<<i))),expected[mask-1]);
});
test('feature card overlap follows captured qOt stack geometry',()=>{
  assert.deepEqual(featureCardPositions([332,332,331]),[-114,18,149.5]);
  assert.deepEqual(featureCardPositions([437]),[-61.5]);
  assert.throws(()=>featureCardPositions([1,1,1,1]));
});
test('intro labels follow the card block bottom and count-specific authored gaps',()=>{
  assert.deepEqual(featureIntroPositions([332,332,331]),{cards:[-114,18,149.5],title:210,number:345,promo:450});
  assert.deepEqual(featureIntroPositions([436]),{cards:[-62],title:121,number:256,promo:361});
});
test('money and token symbol skins follow native metadata, unsupported symbols fail',()=>{
  assert.deepEqual(symbolPresentation({symbol:21}),{id:'tokenSymbol',skin:'expandedReels'});
  assert.equal(symbolPresentation({symbol:30,prize:'mega'}).skin,'jackpots');
  assert.equal(symbolPresentation({symbol:12}).skin,'sym_12');
  assert.throws(()=>symbolPresentation({symbol:0}));
});
test('responsive layout reserves cabinet, jackpot and full control halos across aspect ratios',()=>{
  const inside=(rect,w,h)=>rect.x>=-1e-7&&rect.y>=-1e-7&&rect.x+rect.width<=w+1e-7&&rect.y+rect.height<=h+1e-7;
  const overlaps=(a,b)=>a.x<b.x+b.width-1e-7&&a.x+a.width>b.x+1e-7&&a.y<b.y+b.height-1e-7&&a.y+a.height>b.y+1e-7;
  for(const[w,h]of [[1280,720],[1440,900],[1920,1080],[390,844],[320,568],[360,640],[480,640],[600,610],[768,1024],[844,390],[640,360],[1024,600],[1024,768]]){
    const l=computeLayout(w,h);assert.equal(l.portrait,h>w);
    assert.ok(inside(l.cabinet,w,h),`cabinet outside ${w}x${h}`);assert.ok(inside(l.jackpotBounds,w,h),`jackpots outside ${w}x${h}`);
    for(const[name,r]of Object.entries(l.rects))assert.ok(inside(r,w,h),`${name} hit area outside ${w}x${h}`);
    for(const[name,r]of Object.entries(l.controlVisuals)){
      assert.ok(inside(r,w,h),`${name} art outside ${w}x${h}`);
      assert.equal(overlaps(r,l.cabinet),false,`${name} intersects cabinet at ${w}x${h}`);
    }
    assert.equal(overlaps(l.jackpotBounds,l.cabinet),false,`jackpots intersect cabinet at ${w}x${h}`);
    const separation=l.portrait?l.controlVisuals.spin.y-l.cabinet.y-l.cabinet.height:l.controlVisuals.spin.x-l.cabinet.x-l.cabinet.width;
    assert.ok(separation>=l.cabinetGap-1e-7,`spin halo lacks cabinet gap at ${w}x${h}`);
    const jackpotGap=l.portrait?l.cabinet.y-l.jackpotBounds.y-l.jackpotBounds.height:l.cabinet.x-l.jackpotBounds.x-l.jackpotBounds.width;
    assert.ok(jackpotGap>=l.cabinetGap-1e-7,`jackpot lacks cabinet gap at ${w}x${h}`);
    assert.equal(l.anchors.balance.y,l.anchors.wager.y);assert.equal(l.anchors.balance.y,l.anchors.win.y);
    assert.ok(l.controlVisuals.spin.width>l.rects.spin.width,'the spinning tracer must be reserved beyond the hit target');
  }
});

test('measured native four- and six-row cabinet/pile bodies fit the same stable reserved layout',()=>{
  const measured={landscape:[[-662.5,-616,662.5,333.62],[-544.81,-596.36,544.81,501.21]],portrait:[[-662.5,-616,662.5,333.62],[-681,-656.96,681.01,715]]};
  for(const[w,h]of [[1280,720],[1440,900],[390,844],[320,568],[844,390]]){
    const l=computeLayout(w,h);
    for(const[left,top,right,bottom]of measured[l.orientation]){
      const actual={left:l.cx+(l.reel.x+left*l.reel.scale)*l.scale,right:l.cx+(l.reel.x+right*l.reel.scale)*l.scale,
        top:l.cy+(l.reel.y+top*l.reel.scale)*l.scale,bottom:l.cy+(l.reel.y+bottom*l.reel.scale)*l.scale};
      assert.ok(actual.left>=l.cabinet.x-1e-6&&actual.right<=l.cabinet.x+l.cabinet.width+1e-6);
      assert.ok(actual.top>=l.cabinet.y-1e-6&&actual.bottom<=l.cabinet.y+l.cabinet.height+1e-6);
    }
  }
  assert.throws(()=>computeLayout(0,720),RangeError);assert.throws(()=>computeLayout(390,NaN),RangeError);
});
test('count-up classification uses captured settings rather than payout authority',()=>{
  const s={standardWinLevels:{Small:{ratioMin:1.01,ratioMax:2.99},Pre_multiplier_big:{ratioMin:15,ratioMax:100000}},bwWinLevels:{Bigwin:{ratioMin:15,ratioMax:29.99}}};
  assert.equal(classifyWin(1500,100,s).name,'Bigwin');
  assert.equal(classifyWin(1500,100,s).big,true);
  assert.equal(formatMinor(12345),'123.45');
  assert.throws(()=>formatMinor(0.5));
});
