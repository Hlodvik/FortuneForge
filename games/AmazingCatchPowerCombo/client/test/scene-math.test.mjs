import test from 'node:test';
import assert from 'node:assert/strict';
import {CABINET_ASSEMBLY,cabinetGeometry,cabinetControlRects} from '../src/cabinet.mjs';
import {COLUMN_SPACING_SCALE,REEL_GRID_WIDTH,SYMBOL_SIZE} from '../src/scene-math.mjs';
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
test('the wider reel window keeps the middle preview height and round controls',()=>{
  const {reel,scale}=computeLayout(826,782);
  const pixels=reel.scale*scale;
  const {opening}=cabinetGeometry();
  assert.equal(Math.round(opening.width*pixels),414);
  assert.equal(Math.round(opening.height*pixels),245);
  const {auto,turbo}=cabinetControlRects();
  assert.equal(auto.width,turbo.width);
  assert.equal(auto.height,turbo.height);
  assert.ok(Math.abs(auto.width/auto.height-1)<.02);
  for(const rows of [4,6]){
    const glass=cabinetGeometry(rows===6?1:0).opening;
    const halfCell=SYMBOL_SIZE*COLUMN_SPACING_SCALE/2;
    assert.equal(glass.width,REEL_GRID_WIDTH*COLUMN_SPACING_SCALE);
    assert.equal(glass.height,rows*SYMBOL_SIZE);
    assert.equal(cellPosition(0,0,rows).x*COLUMN_SPACING_SCALE-halfCell,glass.x);
    assert.equal(cellPosition(5,0,rows).x*COLUMN_SPACING_SCALE+halfCell,glass.x+glass.width);
  }
});
test('the main reel window grows beyond its previous preview and desktop widths',()=>{
  for (const [width,height,oldWidth] of [[826,782,284],[1280,720,324]]) {
    const {reel,scale}=computeLayout(width,height);
    const glassWidth=cabinetGeometry().opening.width*reel.scale*scale;
    assert.ok(glassWidth>oldWidth,`${width}×${height} reel window only spans ${glassWidth}px`);
  }
  assert.throws(()=>computeLayout(0,720),RangeError);assert.throws(()=>computeLayout(390,NaN),RangeError);
});

test('the opening, connected controls, right crank, prize row and footer fit throughout expansion',()=>{
  const viewports=[[826,782],[1280,720],[1440,900],[1920,1080],[390,844],[320,568],[360,640],
    [480,640],[600,610],[768,1024],[900,1100],[844,390],[640,360],[1024,600],[1024,768]];
  const epsilon=1e-6;
  const right=r=>r.x+r.width, bottom=r=>r.y+r.height;
  const inside=(r,outer)=>r.width>0 && r.height>0 && r.x>=outer.x-epsilon && r.y>=outer.y-epsilon &&
    right(r)<=right(outer)+epsilon && bottom(r)<=bottom(outer)+epsilon;
  for (const [width,height] of viewports) for (const expansion of [0,.25,.5,.75,1]) {
    const label=`${width}×${height}, expansion ${expansion}`;
    const view={x:0,y:0,width,height};
    const {portrait,cx,cy,reel,scale,cabinet,headerPixelHeight,lowerRow,rects,anchors}=computeLayout(width,height,expansion);
    const geometry=cabinetGeometry(expansion);
    const project=r=>({x:cx+(reel.x+r.x*reel.scale)*scale, y:cy+(reel.y+r.y*reel.scale)*scale,
      width:r.width*reel.scale*scale, height:r.height*reel.scale*scale});
    const body=project(geometry.body), glass=project(geometry.opening);
    assert.equal(portrait,height>width);
    assert.ok(inside(cabinet,view) && inside(body,cabinet),`cabinet outside reserved area at ${label}`);
    assert.ok(headerPixelHeight>0 && body.y>=headerPixelHeight,`title clearance at ${label}`);
    assert.ok(inside(glass,body),`reel opening clipped at ${label}`);
    for (const [name,local] of Object.entries(cabinetControlRects(expansion))) {
      const control=project(local);
      assert.ok(inside(control,body) && control.y>=bottom(glass),`${name} outside console at ${label}`);
    }
    const {pivot}=CABINET_ASSEMBLY.crank;
    const axle=project({...geometry.project(pivot.x,pivot.y),width:0,height:0});
    const spinTarget={x:axle.x,y:axle.y-22,width:44,height:44};
    assert.ok(axle.x>=right(body) && inside(spinTarget,view),`insufficient space for right crank at ${label}`);

    assert.ok(inside(lowerRow,view) && lowerRow.y>=bottom(body)-epsilon,`prize row clearance at ${label}`);
    assert.equal(lowerRow.cards.length,3);
    // Prize cards have centered anchors, while the guide uses its upper-left corner.
    const cards=lowerRow.cards.map(r=>({...r,x:r.x-r.width/2,y:r.y-r.height/2}));
    let edge=lowerRow.x;
    for (const item of [...cards,lowerRow.guide]) {
      assert.ok(inside(item,lowerRow) && item.x>=edge-epsilon,`overlapping or clipped lower panels at ${label}`);
      edge=right(item);
    }
    for (const button of [rects.menu,rects.sound]) {
      assert.ok(inside(button,view) && button.y>=bottom(lowerRow)-epsilon,`footer button clearance at ${label}`);
    }
    assert.ok(right(rects.menu)<=rects.sound.x,`overlapping footer buttons at ${label}`);
    for (const {x,y,fontSize} of [anchors.balance,anchors.win]) {
      assert.ok(x>=0 && x<=width && y-fontSize>=bottom(lowerRow)-epsilon && y+fontSize<=height,
        `wallet text clearance at ${label}`);
    }
  }
});
test('count-up classification uses captured settings rather than payout authority',()=>{
  const s={standardWinLevels:{Small:{ratioMin:1.01,ratioMax:2.99},Pre_multiplier_big:{ratioMin:15,ratioMax:100000}},bwWinLevels:{Bigwin:{ratioMin:15,ratioMax:29.99}}};
  assert.equal(classifyWin(1500,100,s).name,'Bigwin');
  assert.equal(classifyWin(1500,100,s).big,true);
  assert.equal(formatMinor(12345),'123.45');
  assert.throws(()=>formatMinor(0.5));
});
