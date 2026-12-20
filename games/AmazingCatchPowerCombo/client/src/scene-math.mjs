import assembly from './config/cabinet-assembly.json' with { type: 'json' };
import art from './config/original-art-assets.json' with { type: 'json' };

export const SYMBOL_SIZE = 160;
export const REEL_GRID_WIDTH = 6 * SYMBOL_SIZE;
export const COLUMN_SPACING_SCALE = (assembly.native.windowRight - assembly.native.windowLeft) / REEL_GRID_WIDTH;
export const CABINET_ART_SCALE = REEL_GRID_WIDTH / (assembly.openingSource.right - assembly.openingSource.left);
export const FEATURE_ORDER = Object.freeze(['giantReels', 'multiCollect', 'cashReel']);
export const FEATURE_SKINS = Object.freeze({giantReels: '01_reels_extension', multiCollect: '02_multiple_collects', cashReel: '03_golden_reel'});
export const TOKEN_SKINS = Object.freeze({20: 'multipleCollects', 21: 'expandedReels', 22: 'goldenReel'});
export const NATIVE_EFFECTS=Object.freeze({trailLimit:12,trailFadeMs:600,preWinLimit:36,preWinMaxMs:4000,glowFadeMs:140,glowPulseMs:140,glowOpacity:.5,shakeMs:200,shakeCount:10,shakeY:4});
export const NATIVE_GEMS=Object.freeze({initialLevel:1,maxLevel:4,collectionsPerLevel:4,flyersPerToken:5,particleLifeMs:300,particlesPerFrame:3,particleLimit:600,particleSize:100,particleSpread:10,particleDrift:10});
export const GEM_COLLECTION_PACING=Object.freeze({durationScale:1.8,minimumMs:1000,maximumMs:1300});
export function gemPresentationDuration(sourceMs){
  if(!Number.isFinite(sourceMs)||sourceMs<0)throw new RangeError('Gem path duration must be nonnegative');
  return Math.max(GEM_COLLECTION_PACING.minimumMs,Math.min(GEM_COLLECTION_PACING.maximumMs,sourceMs*GEM_COLLECTION_PACING.durationScale));
}

export function groupGemTokens(tokens){return FEATURE_ORDER.flatMap(feature=>{const matching=tokens.filter(token=>token.feature===feature);return matching.length?[{feature,positions:matching.map(token=>token.cell),activated:matching.some(token=>token.activated),retriggered:matching.some(token=>token.retriggered)}]:[]})}

export function advanceGemPile({level,count}){
  if(level>=NATIVE_GEMS.maxLevel)return {level,count,raised:false};
  const next=count+1,raised=next>=NATIVE_GEMS.collectionsPerLevel;
  return {level:raised?level+1:level,count:raised?0:next,raised};
}

/** Source cubic path with sinusoidal acceleration and the curve's 200-division arc-length table. */
export function gemFlight(start,end,side,random=Math.random){
  const sample=(min,max)=>min+(max-min)*random(),dx=end.x-start.x,dy=end.y-start.y,distance=Math.hypot(dx,dy);
  const backAt=sample(.35,.65),backStrength=sample(.2,.55),frontAt=sample(.2,.8),frontStrength=sample(.2,.5);
  const c1={x:start.x-dx*backAt+dy*backStrength*side,y:start.y-dy*backAt-dx*backStrength*side};
  const c2={x:start.x+dx*frontAt+dy*frontStrength*side,y:start.y+dy*frontAt-dx*frontStrength*side};
  const cubic=t=>{const u=1-t;return {x:u*u*u*start.x+3*u*u*t*c1.x+3*u*t*t*c2.x+t*t*t*end.x,y:u*u*u*start.y+3*u*u*t*c1.y+3*u*t*t*c2.y+t*t*t*end.y}};
  const lengths=[0];let previous=start;
  for(let i=1;i<=200;i++){const p=cubic(i/200);lengths.push(lengths.at(-1)+Math.hypot(p.x-previous.x,p.y-previous.y));previous=p;}
  return {duration:300+distance*.4,point(progress){if(progress<=0)return {...start};if(progress>=1)return {...end};const target=(1-Math.cos(progress*Math.PI/2))*lengths.at(-1);let i=1;while(lengths[i]<target)i++;const span=lengths[i]-lengths[i-1],t=(i-1+(span?(target-lengths[i-1])/span:0))/200;return cubic(t)}};
}

export function restoredGemPiles(value,feature){
  const result={};
  for(const id of FEATURE_ORDER){const item=value?.[id],valid=Number.isInteger(item?.level)&&item.level>=1&&item.level<=6&&Number.isInteger(item?.count)&&item.count>=0&&item.count<4;let level=valid?item.level:1,count=valid?item.count:0;if(feature?.active.includes(id))level=6;else if(level>=5){level=1;count=0;}result[id]={level,count};}
  return result;
}

export function symbolPresentation(cell) {
  const id = cell?.symbol;
  if (id === 1) return {id: 'wildSymbol', skin: 'default'};
  if (id === 2) return {id: 'collectSymbol', skin: 'default'};
  if (id >= 3 && id <= 12) return {id: 'winAnimations', skin: `sym_${id}`};
  if (Object.hasOwn(TOKEN_SKINS, id)) return {id: 'tokenSymbol', skin: TOKEN_SKINS[id]};
  if (id === 30) return {id: 'moneySymbol', skin: cell.prize ? 'jackpots' : 'regular'};
  throw new TypeError(`Unsupported native symbol ${id}`);
}

export function cellPosition(column, row, rows) {
  if (![4, 6].includes(rows) || !Number.isInteger(column) || column < 0 || column > 5 || !Number.isInteger(row) || row < 0 || row >= rows) throw new RangeError('Cell lies outside the native reel grid');
  return {x: (column - 2.5) * SYMBOL_SIZE, y: (row - (rows - 1) / 2) * SYMBOL_SIZE};
}

/** Projects retained outcome art into the current feature frame; it cannot award outcomes. */
export function recoveryDisplayBoard(board,feature) {
  const targetRows=feature?.active.includes('giantReels')?6:4;
  return board.map(column=>{
    if(column.length===targetRows)return [...column];
    if(column.length===6&&targetRows===4)return column.slice(1,5);
    if(column.length===4&&targetRows===6)return [column[0],...column,column.at(-1)];
    throw new RangeError('Retained outcome must contain four or six rows');
  });
}

export function preBigWinTimeline(groups) {
  if(!groups.length)return [];
  const cycles=[];let start=0,index=0;
  while(start<NATIVE_EFFECTS.preWinMaxMs){
    const remaining=1-start/NATIVE_EFFECTS.preWinMaxMs,fadeInMs=5+10*remaining,fadeOutMs=50+100*remaining,reelDelayMs=10+10*remaining;
    const duration=6*reelDelayMs+fadeInMs+fadeOutMs;
    cycles.push({start,duration,cells:groups[index%groups.length],fadeInMs,fadeOutMs,reelDelayMs});start+=duration;index++;
  }
  return cycles;
}

export function preBigWinOpacity(elapsed,column,cycle) {
  const t=elapsed-cycle.start-column*cycle.reelDelayMs;
  if(t<0)return 0;
  if(t<cycle.fadeInMs)return t/cycle.fadeInMs;
  return Math.max(0,1-(t-cycle.fadeInMs)/cycle.fadeOutMs);
}

export function featureCombination(active = []) {
  const suffix = {giantReels: 'giant_reels', multiCollect: 'multi_collect', cashReel: 'golden_reel'};
  return FEATURE_ORDER.filter(id => active.includes(id)).map(id => suffix[id]).join('_');
}

export function featureCardPositions(heights) {
  const origin=[0,80,40,80][heights.length];
  if(origin===undefined)throw new RangeError('Native feature intro supports one to three cards');
  let edge=200;
  return heights.map(height=>{if(!Number.isFinite(height)||height<=0)throw new RangeError('Native card height must be positive');const center=edge-height/2;edge=center-height/2+200;return -(origin+center)});
}

export function featureIntroPositions(heights) {
  const cards=featureCardPositions(heights);
  const bottom=Math.max(...cards.map((y,index)=>y+heights[index]/2));
  const title=bottom-200+35+[0,130,110,60][heights.length];
  return {cards,title,number:title+135,promo:title+240};
}

export function classifyWin(winMinor, wagerMinor, settings) {
  const ratio = wagerMinor > 0 ? winMinor / wagerMinor : 0;
  const standard = settings?.standardWinLevels ?? {};
  const big = settings?.bwWinLevels ?? {};
  const candidates = [...Object.entries(big),...Object.entries(standard).filter(([name])=>name!=='Pre_multiplier_big')];
  const match = candidates.find(([, item]) => ratio >= item.ratioMin && ratio <= item.ratioMax);
  if (!match && ratio > 0) {
    // Authored intervals leave small decimal gaps. Use the preceding stage.
    const previous = candidates.filter(([, item]) => ratio >= item.ratioMin).sort((a,b) => b[1].ratioMin-a[1].ratioMin)[0];
    if (previous) return {name: previous[0], ratio, ...previous[1], big: Object.hasOwn(big, previous[0])};
  }
  return match ? {name: match[0], ratio, ...match[1], big: Object.hasOwn(big, match[0])} : null;
}

export function formatMinor(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError('Display amount must be nonnegative integer minor units');
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}`;
}

// Fit the glass, frame and attached controls together. The rod runs offscreen.
const body = assembly.native;
const axle = (assembly.crank.pivot.x - assembly.bodySource.right) * CABINET_ART_SCALE;
const gripReach = Math.max(...assembly.crank.grips.map(({frame}) =>
  (frame.x + frame.width - assembly.crank.pivot.x) * CABINET_ART_SCALE));

export function computeLayout(width, height, expansion = 0) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) throw new RangeError('Scene viewport must be positive');
  const portrait = height > width;
  const worldWidth = portrait ? 1440 : Math.max(2400, 1350 * width / height);
  const worldHeight = portrait ? Math.max(2350, 1440 * height / width) : 1350;
  const scale = Math.min(width / worldWidth, height / worldHeight);
  const cx = width / 2, cy = height / 2;
  const gap = Math.max(5, Math.min(12, width * .012, height * .012));
  const headerPixelHeight = Math.min(98, height * .1, width * .58 * art.gameLogo.height / art.gameLogo.width);
  const rowHeight = Math.max(48, Math.min(100, width * .136, height * .12));
  const rowWidth = Math.min(1120, width - 24, rowHeight * 11.5);
  const guideWidth = rowHeight * 2, prizeWidth = (rowWidth - guideWidth - gap * 3) / 3;
  const systemSize = width < 600 ? 28 : 32;
  const topLimit = 8 + headerPixelHeight + gap;
  const bottomLimit = height - systemSize - 16 - rowHeight - gap;
  const bodyTop = body.top - body.expansionUp * Math.max(0, Math.min(1, expansion));
  const bodyWidth = body.right - body.left, bodyHeight = body.bottom - bodyTop;

  // Reserve the axle and the winding grips on the right. Only narrow screens
  // need shorter grips. Keep the reel centered until the crank needs room.
  const reach = axle + gripReach * Math.min(1, Math.max(.6, width / 820));
  // Leave some rod and shoreline visible instead of filling every available pixel.
  const preferredScale = Math.max(width * .445, height * .43) / REEL_GRID_WIDTH;
  const fit = Math.max(.0001, Math.min(preferredScale,
    (width - 20) / (bodyWidth + reach), (bottomLimit - topLimit) * .94 / bodyHeight));
  const x = Math.min(cx, width - 10 - (body.right + reach) * fit);
  const y = Math.min(bottomLimit - body.bottom * fit, Math.max(cy, topLimit - bodyTop * fit));
  const reel = { x: (x - cx) / scale, y: (y - cy) / scale, scale: fit / scale };
  const cabinet = { x: x + body.left * fit, y: y + bodyTop * fit, width: bodyWidth * fit, height: bodyHeight * fit };
  const left = (width - rowWidth) / 2, rowY = cabinet.y + cabinet.height + gap;
  const cards = Array.from({length: 3}, (_, i) => ({
    x: left + prizeWidth / 2 + i * (prizeWidth + gap), y: rowY + rowHeight / 2, width: prizeWidth, height: rowHeight,
  }));
  const guide = { x: left + rowWidth - guideWidth, y: rowY, width: guideWidth, height: rowHeight };
  const lowerRow = { x: left, y: rowY, width: rowWidth, height: rowHeight, cards, guide };
  const systemButton = x => ({ x, y: height - systemSize - 7, width: systemSize, height: systemSize });
  const rects = { menu: systemButton(8), sound: systemButton(16 + systemSize) };
  const anchor = x => ({ x, y: height - 18, fontSize: Math.max(10, Math.min(18, scale * 32)), width: width * .3 });
  const anchors = { balance: anchor(width * .3), win: anchor(width * .7) };
  return { width, height, portrait, orientation: portrait ? 'portrait' : 'landscape', worldWidth, worldHeight,
    scale, cx, cy, expansion, reel, rects, anchors, cabinet, lowerRow, headerPixelHeight };
}
