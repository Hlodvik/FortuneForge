export const TURBO_ANIMATION_RATE=.3;
const STRIP_SYMBOLS=Object.freeze([1,2,3,4,5,6,7,8,9,10,11,12,20,21,22,30]);
export const cosmeticStripSymbol=(column,serial,index)=>STRIP_SYMBOLS[(column*3+serial*7+index)%STRIP_SYMBOLS.length];

/** User-selected presentation pacing. Captured settings and paid outcomes stay unchanged. */
export const SPIN_PRESENTATION=Object.freeze({
  normal:Object.freeze({symbolsPerSecond:10,minimumMs:800,stopSpacingMs:80,settleMs:180}),
  fast:Object.freeze({symbolsPerSecond:20,minimumMs:600,stopSpacingMs:50,settleMs:300}),
});

/** A ring of complete repeated strips keeps every recycle beyond the visible window. */
export function createReelRing(rows){
  if(![4,6].includes(rows))throw new RangeError('Native reel rings support four or six rows');
  const slots=rows*Math.ceil((rows+4)/rows),guards=(slots-rows)/2,spacing=160;
  let offset=0,distance=0,recycled=0;
  return {rows,slots,guards,spacing,advance(units){
    if(!Number.isFinite(units)||units<0)throw new RangeError('Reel travel must be nonnegative');
    distance+=units;const total=offset+units,wraps=Math.floor(total/spacing);offset=total-wraps*spacing;recycled+=wraps;return wraps;
  },position(index){return (index-guards-(rows-1)/2)*spacing+offset;},get offset(){return offset;},get distance(){return distance;},get recycled(){return recycled;}};
}
