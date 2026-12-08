import {Sprite,BLEND_MODES} from 'pixi.js';
import {NATIVE_GEMS} from './scene-math.mjs';

/** Uses only captured native particle bitmaps and the authored 4x4 coin/gem sheets. */
export function createNativeParticles(native,{random=Math.random}={}) {
  const particles=new Set(),emitters=new Set();
  const between=(a,b)=>a+(b-a)*random();
  function remove(p){particles.delete(p);p.owner?.particles.delete(p);if(!p.sprite.destroyed){p.sprite.parent?.removeChild(p.sprite);p.sprite.destroy({texture:false,baseTexture:false})}}
  function create(parent,{x=0,y=0,sheet,texture,life=1000,size=100,vx=0,vy=0,gravity=0,rotation=0,frameTime=50,fade=true,additive=false}){
    const frames=sheet?native.sheet(sheet,4,4):null,sprite=frames?new Sprite(frames[0]):native.sprite(texture);sprite.anchor.set(.5);sprite.position.set(x,y);sprite.width=sprite.height=size;if(additive)sprite.blendMode=BLEND_MODES.ADD;parent.addChild(sprite);
    const particle={sprite,frames,texture:texture??sheet,life,age:0,vx,vy,gravity,rotation,frameTime,fade};particles.add(particle);return particle;
  }
  function fountain(parent,{x=0,y=300,gemRain=false}={}){
    const emitter={elapsed:0,carry:0,stopped:false};emitters.add(emitter);
    emitter.emit=()=>{
      if(gemRain)create(parent,{sheet:'gem_particles',x:x+between(-600,600),y:y-900,life:10000,size:between(100,200),vy:between(.6,1.1)*200,rotation:between(.05,.1),frameTime:between(30,70),fade:false});
      else{const angle=between(65,115)*Math.PI/180,speed=between(3,4)*180;create(parent,{sheet:'coins',x,y,life:between(3000,4550),size:between(50,150),vx:Math.cos(angle)*speed,vy:-Math.sin(angle)*speed,gravity:300,frameTime:between(30,70)})}
    };
    emitter.period=gemRain?1/.009:1/.04;
    return ()=>{emitter.stopped=true;emitters.delete(emitter)};
  }
  function explosion(parent,{x=0,y=0,texture='mediumWinParticle',amount=120}={}){
    for(let i=0;i<amount;i++){const angle=random()*Math.PI*2;create(parent,{texture,x,y,life:between(750,1500),size:between(25,125),vx:Math.cos(angle)*between(50,500),vy:Math.sin(angle)*between(25,300),rotation:between(1,10),additive:true})}
  }
  function gemTrail(parent,{texture,position}){
    const emitter={particles:new Set(),stopped:false};emitters.add(emitter);
    emitter.update=()=>{const p=position();if(!p||parent.destroyed)return;for(let i=0;i<NATIVE_GEMS.particlesPerFrame;i++){if(emitter.particles.size>=NATIVE_GEMS.particleLimit)remove(emitter.particles.values().next().value);const angle=random()*Math.PI*2,spread=NATIVE_GEMS.particleSpread/2,speed=NATIVE_GEMS.particleDrift/(NATIVE_GEMS.particleLifeMs/1000),particle=create(parent,{texture,x:p.x+between(-spread,spread),y:p.y+between(-spread,spread),size:NATIVE_GEMS.particleSize,life:NATIVE_GEMS.particleLifeMs,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,fade:false,additive:true});particle.owner=emitter;particle.shrink=true;particle.startRotation=between(-Math.PI*2,Math.PI*2);emitter.particles.add(particle);}};
    return ()=>{emitter.stopped=true;emitters.delete(emitter)};
  }
  function update(deltaMs){
    const dt=deltaMs/1000;
    for(const emitter of emitters){if(emitter.update){emitter.update();continue;}emitter.carry+=deltaMs;while(emitter.carry>=emitter.period){emitter.carry-=emitter.period;emitter.emit()}}
    for(const p of [...particles]){p.age+=deltaMs;if(p.age>=p.life||p.sprite.destroyed||!p.sprite.parent||p.sprite.parent.destroyed){remove(p);continue}p.vy+=p.gravity*dt;p.sprite.x+=p.vx*dt;p.sprite.y+=p.vy*dt;p.sprite.rotation+=p.rotation*dt;if(p.shrink){p.sprite.width=p.sprite.height=NATIVE_GEMS.particleSize*(1-p.age/p.life);p.sprite.rotation=p.startRotation*(1-p.age/p.life);}if(p.frames)p.sprite.texture=p.frames[Math.floor(p.age/p.frameTime)%p.frames.length];if(p.fade)p.sprite.alpha=Math.min(1,(p.life-p.age)/350);}
  }
  function clear(){emitters.clear();for(const p of [...particles])remove(p)}
  return {fountain,explosion,gemTrail,update,clear,destroy:clear,get activeCount(){return particles.size},get textureCounts(){const counts={};for(const p of particles)counts[p.texture]=(counts[p.texture]??0)+1;return counts;}};
}
