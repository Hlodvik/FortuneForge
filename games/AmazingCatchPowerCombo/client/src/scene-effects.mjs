import {Graphics,BLEND_MODES} from 'pixi.js';
import {NATIVE_EFFECTS,cellPosition,preBigWinTimeline,preBigWinOpacity} from './scene-math.mjs';

/** Native bitmap pools and clocks from game.js collector tracking and pre-big-win flows. */
export function createSceneEffects(native,{onCue=()=>{}}={}) {
  const trailPool=[],flashPool=[],trails=new Map(),extras=new Set(),leasedFlashes=new Map();let createdTrails=0,createdFlashes=0,destroyed=false;
  const acquire=(pool,id,limit,created)=>{if(pool.length)return pool.pop();if(created()>=limit)return null;const sprite=native.sprite(id);sprite.blendMode=BLEND_MODES.ADD;return sprite};
  function freeTrail(key){const trail=trails.get(key);if(!trail)return;trails.delete(key);trail.sprite.parent?.removeChild(trail.sprite);trail.sprite.alpha=0;trailPool.push(trail.sprite);onCue('collector-trail-end',{column:trail.column})}
  function trackCollector(key,{parent,column,position,isMoving}){
    if(destroyed||trails.has(key))return false;
    const sprite=acquire(trailPool,'spinTrail',NATIVE_EFFECTS.trailLimit,()=>createdTrails);if(!sprite)return false;
    if(!sprite.nativePooled){sprite.nativePooled=true;createdTrails++}sprite.alpha=1;sprite.width=160;sprite.height=1120;parent.addChild(sprite);
    const initial=position();if(!initial){parent.removeChild(sprite);trailPool.push(sprite);return false}
    sprite.position.copyFrom(initial);trails.set(key,{sprite,column,position,isMoving,fadeAge:null});onCue('collector-trail-start',{column});return true;
  }
  function releaseColumn(column,immediate=false){for(const[key,trail]of trails)if(trail.column===column){if(immediate)freeTrail(key);else trail.fadeAge??=0}}
  function update(deltaMs){for(const[key,trail]of [...trails]){const p=trail.position();if(!p||trail.sprite.parent?.destroyed){freeTrail(key);continue}trail.sprite.position.copyFrom(p);if(!trail.isMoving())trail.fadeAge??=0;if(trail.fadeAge!==null){trail.fadeAge+=deltaMs;trail.sprite.alpha=Math.max(0,1-trail.fadeAge/NATIVE_EFFECTS.trailFadeMs);if(trail.fadeAge>=NATIVE_EFFECTS.trailFadeMs)freeTrail(key)}}}
  function freeExtra(item){extras.delete(item);if(!item.destroyed){item.parent?.removeChild(item);item.destroy({children:true,texture:false,baseTexture:false})}}
  function freeFlash(sprite,lease){if(leasedFlashes.get(sprite)!==lease)return;leasedFlashes.delete(sprite);sprite.parent?.removeChild(sprite);sprite.alpha=0;if(!sprite.destroyed)flashPool.push(sprite)}
  async function preBigWin({groups,rows,parent,screenParent,world,layout,animate,shake}){
    const cycles=preBigWinTimeline(groups);if(destroyed||!cycles.length)return false;
    const unique=new Map(groups.flat().map(position=>[position.join(':'),position])),flashes=new Map(),lease=Symbol('native-pre-win');
    for(const [key,[column,row]]of unique){const sprite=acquire(flashPool,'preBigWin',NATIVE_EFFECTS.preWinLimit,()=>createdFlashes);if(!sprite)continue;if(!sprite.nativePooled){sprite.nativePooled=true;createdFlashes++}sprite.alpha=0;sprite.position.copyFrom(cellPosition(column,row,rows));parent.addChild(sprite);flashes.set(key,sprite);leasedFlashes.set(sprite,lease)}
    const shade=new Graphics().beginFill(282).drawRect(-2000,-2000,4000,4000).endFill();shade.alpha=0;world.addChildAt(shade,0);extras.add(shade);
    const ratio=layout.width/layout.height,portraitZoom=ratio<=.5?.94:ratio>=1?.5:.94+(.5-.94)*(ratio-.5)/.5;
    const left=layout.portrait?-620/portraitZoom-200/3:100-layout.width-200/3;
    const glows=Array.from({length:4},(_,i)=>{const glow=native.sprite('sideGlow');glow.blendMode=BLEND_MODES.ADD;const sign=[1,-1,-1,1][i];glow.position.set(layout.cx+sign*left*layout.scale,layout.cy-(layout.portrait?0:50)*layout.scale);glow.scale.set(sign*(layout.portrait?4:5)*layout.scale,(layout.height+100)/50);glow.alpha=0;screenParent.addChild(glow);extras.add(glow);return glow});
    const total=cycles.at(-1).start+cycles.at(-1).duration;onCue('pre-big-win-start',{cells:unique.size,cycles:cycles.length,durationMs:total});
    try{
      const complete=await animate(total,progress=>{
        const elapsed=progress*total,cycle=cycles.find(c=>elapsed>=c.start&&elapsed<c.start+c.duration)??cycles.at(-1),active=new Set(cycle.cells.map(p=>p.join(':')));
        for(const[key,sprite]of flashes)sprite.alpha=active.has(key)?preBigWinOpacity(elapsed,Number(key.split(':')[0]),cycle):0;
        shade.alpha=.5*Math.min(1,elapsed/500);
        const fade=Math.min(1,elapsed/NATIVE_EFFECTS.glowFadeMs),pulse=.5+.5*(1-Math.abs((elapsed/NATIVE_EFFECTS.glowPulseMs)%2-1));
        glows.forEach((sprite,i)=>{sprite.alpha=fade*(i===0||i===2?pulse:.5)});
        shake(NATIVE_EFFECTS.shakeY*Math.sin(elapsed/NATIVE_EFFECTS.shakeMs*Math.PI*2*NATIVE_EFFECTS.shakeCount));
      });
      if(!complete)return false;
      const initial=glows.map(glow=>glow.alpha);await animate(NATIVE_EFFECTS.glowFadeMs,t=>{shade.alpha=.5*(1-t);glows.forEach((glow,i)=>{glow.alpha=initial[i]*(1-t)})});
      return true;
    }finally{
      shake(0);for(const sprite of flashes.values())freeFlash(sprite,lease);for(const glow of glows)freeExtra(glow);freeExtra(shade);onCue('pre-big-win-end');
    }
  }
  function clear(){for(const key of [...trails.keys()])freeTrail(key);for(const item of [...extras])freeExtra(item);for(const[sprite,lease]of [...leasedFlashes])freeFlash(sprite,lease)}
  function destroy(){if(destroyed)return;clear();destroyed=true;for(const sprite of [...trailPool,...flashPool])sprite.destroy({texture:false,baseTexture:false});trailPool.length=flashPool.length=0}
  return {trackCollector,releaseColumn,update,preBigWin,clear,destroy,get diagnostics(){return {activeTrails:trails.size,activeExtras:extras.size,activeFlashes:leasedFlashes.size,pooledTrails:trailPool.length,pooledFlashes:flashPool.length,createdTrails,createdFlashes}}};
}
