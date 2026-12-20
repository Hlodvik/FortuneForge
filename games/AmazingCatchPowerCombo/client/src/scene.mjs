import {Application,Container,Graphics,Sprite,Text,BlurFilter,BLEND_MODES,Matrix} from 'pixi.js';
import {loadNativeResources} from './native-resources.mjs';
import {createAudio} from './audio.mjs';
import {withGameMusicSettings} from './music.mjs';
import {createIslandBackground} from './environment.mjs';
import {createOpeningScreen} from './opening-screen.mjs';
import {createCabinet} from './cabinet.mjs';
import {createPrizePanel,createPrizeLabel} from './prize-panel.mjs';
import {createCollectionClock} from './collection-clock.mjs';
import {createInformationPanel,INFORMATION_PANEL_SIZE} from './information-panel.mjs';
import {ENGLISH} from './language.mjs';
import {createNativeParticles} from './native-particles.mjs';
import {createSceneEffects} from './scene-effects.mjs';
import {cellPosition,computeLayout,symbolPresentation,recoveryDisplayBoard,FEATURE_ORDER,featureCombination,featureIntroPositions,classifyWin,formatMinor,NATIVE_GEMS,groupGemTokens,advanceGemPile,gemFlight,gemPresentationDuration,restoredGemPiles,COLUMN_SPACING_SCALE,REEL_GRID_WIDTH,SYMBOL_SIZE} from './scene-math.mjs';
import {validAccountScope,GAME_ID,TOKEN_FEATURES} from '../../shared/contract.mjs';
import {createReelRing,cosmeticStripSymbol,SPIN_PRESENTATION,TURBO_ANIMATION_RATE} from './spin-motion.mjs';

const BIG_CLIPS={Bigwin:'01_bigwin',Megawin:'02_megawin',Epicwin:'03_epicwin',JustForTheWin:'04_jftwin'};
const FEATURE_CUES={giantReels:['reelsExpansionStart','reelsExpansionEnd'],multiCollect:['multiCollectStart','multiCollectEnd'],cashReel:['goldenReelStart','goldenReelEnd']};
const GEM={giantReels:'purpleGem',multiCollect:'redGem',cashReel:'blueGem'};
const ease=t=>1-(1-t)**3;

/** Displays authoritative results. All motion, counters and particle paths are cosmetic. */
export async function createScene(element,{mediaManifest,presentationStorage,onProgress=()=>{},onCue=()=>{},onIntent=()=>{},onLayout=()=>{}}={}) {
  if(!element || !mediaManifest)throw TypeError('Scene requires a mount element and original media manifest');
  const abort=new AbortController();
  const getConfig=async id=>{const response=await fetch(mediaManifest.configs[id].url,{signal:abort.signal});if(!response.ok)throw Error(`Original configuration ${id}: ${response.status}`);return response.json()};
  const [native,settings,soundSettings]=await Promise.all([loadNativeResources(mediaManifest,{onProgress,signal:abort.signal}),getConfig('gameSettings'),getConfig('soundSettings')]);
  const english=ENGLISH;
  let impactFont;
  if(mediaManifest.fonts?.LocalImpact?.[0]){impactFont=new FontFace('LocalImpact',`url("${mediaManifest.fonts.LocalImpact[0].url}")`);await impactFont.load();document.fonts.add(impactFont);}
  const app=new Application({width:Math.max(1,element.clientWidth),height:Math.max(1,element.clientHeight),backgroundAlpha:0,antialias:true,resolution:Math.min(2,globalThis.devicePixelRatio||1),autoDensity:true,autoStart:false});
  app.view.className='power-combo-canvas';app.view.setAttribute('aria-hidden','true');element.appendChild(app.view);
  app.view.style.cssText='display:block;width:100%;height:100%;position:absolute;inset:0;pointer-events:none;';
  const audio=createAudio(mediaManifest,{soundSettings:mediaManifest.music?withGameMusicSettings(soundSettings):soundSettings,onError:error=>onCue('audio-error',{message:error.message})});
  const particles=createNativeParticles(native);
  const sceneEffects=createSceneEffects(native,{onCue:(event,detail)=>{onCue(event,detail);if(event==='collector-trail-start')void audio.dispatch('collectSpinsBy')}});
  const stage=new Container(),background=new Container(),world=new Container(),reelGroup=new Container(),reelSpace=new Container(),reels=new Container(),effects=new Container(),frameLayer=new Container(),screenEffects=new Container(),hud=new Container(),overlay=new Container();
  app.stage.addChild(stage);stage.addChild(background,world,screenEffects,hud,overlay);world.addChild(reelGroup);reelGroup.addChild(reelSpace,frameLayer);reelSpace.addChild(reels,effects);
  // The backdrop, mask, landings and highlights all use the same column pitch.
  reelSpace.scale.x=COLUMN_SPACING_SCALE;
  const actors=new Set(),animations=new Set(),bindings=[],transients=new Set(),disposedFilters=new WeakSet();
  function disposeFilter(filter){if(!disposedFilters.has(filter)){disposedFilters.add(filter);filter.destroy();}}
  let generation=0,destroyed=false,layout,board=[],feature=null,wagerMinor=20,rows=4,spinning=false,spinElapsed=0,presenting=false,introVisible=false,continueGate=null,skip=false,spinSerial=0,anticipatingReel=null,activeOnboarding=null,summaryCounting=false,summaryActive=false;
  let controls={busy:false,auto:false,sound:true,music:true,effects:true,turbo:false,reducedMotion:false};
  const columns=[],motionColumns=[],cells=new Map(),potLevels=new Map(FEATURE_ORDER.map(id=>[id,1])),potCounters=new Map(FEATURE_ORDER.map(id=>[id,0]));
  let spinMode='normal',spinStopTimes=[],motionClockRunning=false;const motionSnapshots=[];
  let pileAccount=null,pileStorageKey=null;const tutorialSeen=new Set();
  const pileSnapshot=()=>Object.fromEntries(FEATURE_ORDER.map(id=>[id,{level:potLevels.get(id),count:potCounters.get(id)}]));
  function persistPiles(){if(!pileStorageKey||!presentationStorage)return;try{presentationStorage.setItem(pileStorageKey,JSON.stringify(pileSnapshot()));}catch{onCue('presentation-storage-unavailable');}}
  function restorePiles(state){
    const account=validAccountScope(state.accountScope)?state.accountScope:null;let saved=pileSnapshot();
    if(account!==pileAccount){saved=null;pileAccount=account;pileStorageKey=account?`${GAME_ID}:presentation:chests:${account}`:null;if(pileStorageKey&&presentationStorage)try{saved=JSON.parse(presentationStorage.getItem(pileStorageKey));}catch{onCue('presentation-storage-unavailable');}}
    const restored=restoredGemPiles(saved,state.feature);for(const[id,pile]of Object.entries(restored)){potLevels.set(id,pile.level);potCounters.set(id,pile.count);}persistPiles();
  }
  const clearContainer=container=>{for(const child of [...container.children])remove(child)};
  const remove=object=>{
    if(!object)return;const owned=new Set(),visit=node=>{owned.add(node);for(const child of node.children??[])visit(child)};visit(object);
    for(const node of owned){actors.delete(node);transients.delete(node)}
    for(let i=bindings.length-1;i>=0;i--)if(owned.has(bindings[i].object)||owned.has(bindings[i].source))bindings.splice(i,1);
    if(!object.destroyed){object.parent?.removeChild(object);object.destroy({children:true,texture:false,baseTexture:false})}
  };
  function actor(parent,id,skin,clip,loop=true){const object=native.spine(id,skin);actors.add(object);parent.addChild(object);if(clip)play(object,clip,loop);return object}
  function play(object,clip,loop=false){
    if(!object?.skeleton?.data.findAnimation(clip))throw Error(`Missing authored animation ${object?.nativeId}/${clip}`);
    const track=object.state.setAnimation(0,clip,loop);object.update(0);return track.animation.duration*1000;
  }
  const duration=(id,clip)=>mediaManifest.spines[id].animations.find(a=>a.name===clip)?.duration*1000||0;
  function bind(object,source,name,{scale=true}={}){bindings.push({object,source,name,scale})}
  function boneMatrix(source,name){const bone=source.skeleton.findBone(name);if(!bone)throw Error(`Missing authored bone ${source.nativeId}/${name}`);return bone.matrix??new Matrix(bone.a,bone.c,bone.b,bone.d,bone.worldX,bone.worldY)}
  function syncBindings(){for(const binding of bindings){if(binding.object.destroyed)continue;const m=boneMatrix(binding.source,binding.name);binding.object.position.set(m.tx,m.ty);if(binding.scale)binding.object.scale.set(Math.hypot(m.a,m.b),Math.hypot(m.c,m.d));}}
  function cue(event,detail){onCue(event,detail);void audio.dispatch(event)}
  const valid=token=>!destroyed&&token===generation;
  function animate(ms,draw=()=>{},token=generation,{scaleWithTurbo=true}={}){
    if(!valid(token))return Promise.resolve(false);
    const total=skip||controls.reducedMotion?Math.min(ms,100):controls.turbo&&scaleWithTurbo?ms*TURBO_ANIMATION_RATE:ms;
    if(total<=0){draw(1);return Promise.resolve(true)}
    return new Promise(resolve=>animations.add({elapsed:0,total,draw,resolve,token}));
  }
  const wait=(ms,token)=>animate(ms,()=>{},token);
  async function requireContinue(kind,token){
    if(!valid(token))return false;
    const prompt=text(english.common_pressAnywhereToContinue,50);
    if(kind==='bonus-intro'||kind==='feature-intro'){prompt.position.set(0,layout.portrait?750:550);reelGroup.addChild(prompt)}else{prompt.position.set(layout.cx,layout.cy+(layout.portrait?1000:550)*layout.scale);prompt.scale.set(layout.scale);overlay.addChild(prompt)}transients.add(prompt);
    onCue('continue-required',{kind});
    const result=await new Promise(resolve=>{continueGate={token,resolve,kind}});
    remove(prompt);onCue('continue-complete',{kind});return result&&valid(token);
  }
  function continuePresentation(){if(continueGate){const gate=continueGate;continueGate=null;gate.resolve(true)}else if(introVisible)showIntro(false)}
  function quickStop(){skip=true;cue('spinQuickStopRequest');cue('SKIP_COUNTUP');if(summaryCounting)cue('summaryCountUpSkip');if(activeOnboarding)cue({giantReels:'reelsExpansionFast',multiCollect:'multiCollectFast',cashReel:'goldenReelFast'}[activeOnboarding]);if(anticipatingReel!==null)sceneEffects.releaseColumn(anticipatingReel,true);for(const item of animations)item.total=item.elapsed+Math.min(100,item.total-item.elapsed);}
  function finishClip(object){const current=object.state.getCurrent(0);if(current){current.trackTime=current.animation.duration;object.update(0)}}
  async function clipOnce(object,clip,token,after='idle'){const ms=play(object,clip,false);if(!await wait(ms,token))return false;finishClip(object);if(after&&object.skeleton.data.findAnimation(after))play(object,after,true);return true}
  function transientActor(parent,id,skin,clip,loop=false){const a=actor(parent,id,skin,clip,loop);transients.add(a);return a}
  async function transitionFlash(change,token,{fadeInMs=200}={}){
    const flash=new Graphics();flash.beginFill(16774102).drawRect(-2000,-2000,4000,4000).endFill();flash.blendMode=BLEND_MODES.ADD;flash.position.set(layout.cx,layout.cy);flash.scale.set(layout.scale);flash.alpha=0;overlay.addChild(flash);transients.add(flash);
    try{if(!await animate(fadeInMs,t=>{flash.alpha=t},token))return false;if(!valid(token))return false;await change();if(!valid(token))return false;return await animate(1000,t=>{flash.alpha=1-t},token)}finally{remove(flash)}
  }
  function text(value,size=60){const t=new Text(value,{fontFamily:'LocalImpact, Impact, sans-serif',fontSize:size,fill:0xffffff,stroke:0x281345,strokeThickness:4,align:'center',lineJoin:'round'});t.anchor.set(.5);return t}
  function amount(parent,value,options={}){const number=native.number(formatMinor(value),options);parent.addChild(number);return number}
  function replaceAmount(holder,value,options={}){clearContainer(holder);amount(holder,value,options)}
  const islandBackground=createIslandBackground({textures:native.textures});background.addChild(islandBackground.display);
  const reelBG=actor(reelSpace,'reelAreaBG','regular','6x4');reelSpace.setChildIndex(reelBG,0);
  const excitementBack=actor(reelSpace,'reelExcitementBack',null,'bg_excitement_loop_6x4'),excitementFront=actor(reelSpace,'reelExcitementFront',null,'bg_excitement_loop_6x4');
  reelSpace.setChildIndex(excitementBack,1);excitementBack.visible=excitementFront.visible=false;
  const frame=actor(frameLayer,'reelAreaFrame','maingame','landscape_6x4');frame.alpha=0;
  const cabinet=createCabinet({textures:native.textures});frameLayer.addChild(cabinet.display);
  const pots=new Container();frameLayer.addChild(pots);bind(pots,frame,'chests',{scale:false});
  const potActors=new Map(FEATURE_ORDER.map((id,i)=>{const p=createCollectionClock(id,{native});actors.add(p);pots.addChild(p);play(p,'idle_1',true);p.position.set((i-1)*325,85);return [id,p]}));
  const prizePanel=createPrizePanel({textures:native.textures}),jackpots=prizePanel.display;hud.addChild(jackpots);
  function jackpotCue(prize,phase){prizePanel.cue(prize,phase);onCue('jackpot',{prize,phase})}
  const modals=createInformationPanel({native,...INFORMATION_PANEL_SIZE});hud.addChild(modals);
  const logo=native.sprite('logo_us');world.addChild(logo);
  const gemTrailLayer=new Container(),gemFlightLayer=new Container();world.addChild(gemTrailLayer,gemFlightLayer);
  const winCounter=new Container();frameLayer.addChild(winCounter);bind(winCounter,frame,'initial_win_countup',{scale:false});
  const fsCounter=new Container(),fsTotal=new Container();frameLayer.addChild(fsCounter,fsTotal);bind(fsCounter,frame,'fs_counter',{scale:false});bind(fsTotal,frame,'fs_total_win',{scale:false});
  const fsLabel=text(english.common_freeSpins,35);fsLabel.y=-36;fsCounter.addChild(fsLabel);
  const fsCounterNumber=new Container();fsCounterNumber.y=15;fsCounter.addChild(fsCounterNumber);
  const fsTotalLabel=text(english.common_totalWin,28);fsTotalLabel.y=-24;fsTotal.addChild(fsTotalLabel);
  const fsTotalNumber=new Container();fsTotalNumber.y=25;fsTotal.addChild(fsTotalNumber);
  const mask=new Graphics();reelSpace.addChild(mask);reels.mask=mask;
  let fittedReelY;
  function syncFrameGeometry(){
    syncBindings();
    if(!layout)return;
    if(layout.expansion!==cabinet.expansion)applyLayout(layout.width,layout.height);
    // A shake can move the assembly between layout passes.
    if(fittedReelY===reelGroup.y)return;
    fittedReelY=reelGroup.y;
    cabinet.fitControlsToViewport(layout.width,layout.height);
    const cabinetControls=cabinet.getLayout();
    for(const id of ['spin','auto','bet','betMinus','betPlus','turbo'])layout.rects[id]=cabinetControls[id];
    layout.cabinetControls=cabinetControls;layout.controlVisuals={...layout.rects};
    onCue('layout',layout);onLayout(layout);
  }
  function theme(nextFeature,nextRows=rows){
    feature=nextFeature??null;rows=nextRows;
    frame.skeleton.setToSetupPose();frame.skeleton.setSkinByName(feature?'freespins':'maingame');frame.skeleton.setSlotsToSetupPose();
    play(frame,`${layout?.orientation??'landscape'}_${rows===6?'6x6':'6x4'}`,true);play(reelBG,rows===6?'6x6':'6x4',false);
    cabinet.setExpansion(rows===6?1:0);
    fsCounter.visible=fsTotal.visible=!!feature;modals.visible=true;
    for(const[id,pot]of potActors)play(pot,`idle_${potLevels.get(id)}`,true);
    if(feature){clearContainer(fsCounterNumber);fsCounterNumber.addChild(native.number(String(feature.remaining),{small:true,scale:.65}));replaceAmount(fsTotalNumber,feature.totalWinMinor,{small:true,maxWidth:400,scale:.8});}
    syncFrameGeometry();
  }
  function cellKey(c,r){return `${c}:${r}`}
  function symbolHolder(column,row=0) {
    const holder=new Container();
    holder.position.copyFrom(cellPosition(column,row,rows));
    holder.scale.x=1/COLUMN_SPACING_SCALE;
    return holder;
  }
  function buildCell(cell,c,r,land=false,register=true){
    const holder=symbolHolder(c,r),spec=symbolPresentation(cell),a=actor(holder,spec.id,spec.skin,land?'land':'idle');
    if(cell.symbol>=20&&cell.symbol<=22)a.scale.set(150/242);
    addCellValue(holder,cell);
    if(register)cells.set(cellKey(c,r),{holder,actor:a,cell,column:c,row:r});return holder;
  }
  function addCellValue(holder,cell){
    if(cell.symbol===30&&(cell.prize||Number.isSafeInteger(cell.moneyMinor))){
      const number=cell.prize?createPrizeLabel(cell.prize,{width:132,height:42}):native.number(formatMinor(cell.moneyMinor??0),{small:true,maxWidth:130,scale:.65});
      number.y=cell.prize?48:8;holder.addChild(number);
    }
  }
  function buildStripCell(cell,c){
    const holder=symbolHolder(c);paintStripCell(holder,cell);return holder;
  }
  function paintStripCell(holder,cell){clearContainer(holder);const id=cell.symbol===30&&cell.prize?'sym_30_jackpot':`sym_${String(cell.symbol).padStart(2,'0')}`;holder.addChild(native.sprite(id));addCellValue(holder,cell);}
  function renderColumn(c,data,land=false){
    let column=columns[c];if(!column){column=new Container();columns[c]=column;reels.addChild(column)}
    for(const child of [...column.children])remove(child);
    for(const[key,cell]of cells)if(cell.column===c)cells.delete(key);
    data.forEach((cell,r)=>column.addChild(buildCell(cell,c,r,land)));
    const top=buildCell(data.at(-1),c,rows-1,false,false),bottom=buildCell(data[0],c,0,false,false);top.y=-rows*80-80;bottom.y=rows*80+80;column.addChild(top,bottom);
  }
  function motionSnapshot(motion){return {moving:motion.moving,distance:motion.ring.distance,offset:motion.ring.offset,recycled:motion.ring.recycled,slots:motion.ring.slots,guards:motion.ring.guards,containerY:motion.container.y,positions:motion.original.map(item=>({id:item.id,y:item.holder.y,symbol:item.cell.symbol})),blurY:motion.filter.blurY};}
  function clearMotionColumn(c){const motion=motionColumns[c];if(!motion)return;motion.moving=false;motionSnapshots[c]=motionSnapshot(motion);motion.container.filters=null;remove(motion.container);disposeFilter(motion.filter);motionColumns[c]=null;}
  function resetColumn(c){clearMotionColumn(c);const column=columns[c];if(column){column.visible=true;column.y=0;if(column.filters){for(const filter of column.filters)disposeFilter(filter);column.filters=null;}delete column.landed;}}
  function startMotionColumn(c,data){
    resetColumn(c);const container=new Container(),ring=createReelRing(rows),filter=new BlurFilter(0,2),holders=[];filter.blurX=0;filter.blurY=12;container.filters=[filter];reels.addChild(container);columns[c].visible=false;
    for(let i=0;i<ring.slots;i++){const row=(i-ring.guards+rows*2)%rows,holder=buildStripCell(data[row],c);holder.y=ring.position(i);container.addChild(holder);holders.push({id:i,holder,cell:data[row]});}
    const motion={column:c,container,ring,holders,original:[...holders],filter,moving:true,draws:0};motionColumns[c]=motion;
    for(const item of holders)if(item.cell.symbol===2&&(feature||c===5))sceneEffects.trackCollector(`${spinSerial}:strip:${c}:${item.id}`,{parent:reelSpace,column:c,position:()=>motion.moving&&!item.holder.destroyed&&item.cell.symbol===2?{x:item.holder.x,y:item.holder.y+reels.y}:null,isMoving:()=>spinning&&motion.moving});
  }
  function updateReelMotion(delta){
    const speed=SPIN_PRESENTATION[spinMode].symbolsPerSecond;
    for(const motion of motionColumns){if(!motion?.moving)continue;const wraps=motion.ring.advance(delta*speed*.16);for(let i=0;i<wraps;i++){const recycled=motion.holders.pop();recycled.cell={symbol:cosmeticStripSymbol(motion.column,spinSerial,motion.draws++)};paintStripCell(recycled.holder,recycled.cell);motion.holders.unshift(recycled);}motion.holders.forEach((item,i)=>{item.holder.y=motion.ring.position(i);if(item.cell.symbol===2&&(feature||motion.column===5))sceneEffects.trackCollector(`${spinSerial}:strip:${motion.column}:${item.id}`,{parent:reelSpace,column:motion.column,position:()=>motion.moving&&!item.holder.destroyed&&item.cell.symbol===2?{x:item.holder.x,y:item.holder.y+reels.y}:null,isMoving:()=>spinning&&motion.moving});});}
  }
  async function settleColumn(c,data,token){
    clearMotionColumn(c);renderColumn(c,data,true);const column=columns[c],profile=SPIN_PRESENTATION[spinMode],filter=new BlurFilter(0,2),travel=profile.symbolsPerSecond*160*(profile.stopSpacingMs/1000)/2;filter.blurX=0;filter.blurY=12;column.filters=[filter];column.visible=true;column.landed=true;column.y=-travel;
    try{await animate(profile.stopSpacingMs,t=>{column.y=-travel*(1-t)**2;filter.blurY=12*(1-t);},token);}finally{if(!column.destroyed&&column.filters?.includes(filter)){column.filters=null;column.y=0;}disposeFilter(filter);}
  }
  function renderBoard(next,land=false){
    board=next;rows=next[0]?.length??4;reels.y=effects.y=rows===6?-SYMBOL_SIZE:0;mask.y=reels.y;
    mask.clear().beginFill(0xffffff).drawRect(-REEL_GRID_WIDTH/2,-rows*SYMBOL_SIZE/2,REEL_GRID_WIDTH,rows*SYMBOL_SIZE).endFill();
    next.forEach((column,c)=>renderColumn(c,column,land));
  }
  function idleSymbols(){for(const cell of cells.values())play(cell.actor,'idle',true)}
  function applyLayout(width,height){
    const resized=layout?.width!==width||layout?.height!==height;
    const previousRowY=layout?.lowerRow.y;
    layout=computeLayout(width,height,cabinet.expansion);
    const {cx,cy,scale,reel,headerPixelHeight,lowerRow}=layout;
    world.position.set(cx,cy);world.scale.set(scale);
    reelGroup.position.set(reel.x,reel.y);reelGroup.scale.set(reel.scale);
    fittedReelY=undefined;
    logo.scale.set(headerPixelHeight/(logo.texture.orig.height*scale));
    logo.position.set(reel.x,(-cy+8+headerPixelHeight/2)/scale);
    const {cards,guide}=lowerRow;
    if(resized||Math.abs(previousRowY-lowerRow.y)>.001){
      prizePanel.layout({cards});
      modals.scale.set(guide.width/INFORMATION_PANEL_SIZE.width);
      modals.position.set(guide.x+guide.width/2,guide.y+guide.height/2);
    }
  }
  function resize(){
    if(destroyed)return;
    const width=Math.max(1,element.clientWidth),height=Math.max(1,element.clientHeight);
    app.renderer.resize(width,height);applyLayout(width,height);
    islandBackground.resize(width,height);
    theme(feature,rows);app.renderer.render(app.stage);
  }
  const observer=new ResizeObserver(resize);observer.observe(element);
  function restoreBackground(){if(!background.destroyed){background.parent?.removeChild(background);stage.addChildAt(background,0)}summaryActive=summaryCounting=false;}
  function cancel(){generation++;motionClockRunning=false;if(continueGate){continueGate.resolve(false);continueGate=null}for(const a of animations){a.resolve(false)}animations.clear();particles.clear();sceneEffects.clear();for(let c=0;c<columns.length;c++)resetColumn(c);for(const a of [...transients])remove(a);removeOpening(true);clearContainer(winCounter);restoreBackground();spinning=false;anticipatingReel=activeOnboarding=null;presenting=false;reelGroup.y=layout?.reel.y??0;excitementBack.visible=excitementFront.visible=false;cue('spinComplete');}
  function updateJackpots(prizes,currency){prizePanel.setValues(prizes,wagerMinor,currency)}
  function showState(state,{preserveAudio=false}={}){
    const themeKey=current=>current?`FS:${featureCombination(current.active)}`:'BASIC',keepAudio=preserveAudio&&themeKey(feature)===themeKey(state.feature);
    cancel();if(!keepAudio)audio.reset();restorePiles(state);wagerMinor=state.wagerMinor??wagerMinor;renderBoard(recoveryDisplayBoard(state.board,state.feature));theme(state.feature,rows);updateJackpots(state.moneyPrizes,state.currency);
    if(!keepAudio){if(state.feature){cue('freespinAmbience');freeSpinLayers(state.feature)}else cue('PostInitGame.enter');}resize();onCue('audio-theme',{preserved:keepAudio});onCue('state',{rows,feature:state.feature});return Promise.resolve();
  }
  function freeSpinLayers(current){if(current.active.length>=2)cue('freespinAmbience2');if(current.active.length>=3)cue('freespinAmbience3')}
  function startSpin(){
    if(spinning||destroyed||!board.length)return;sceneEffects.clear();spinSerial++;spinning=motionClockRunning=true;skip=false;spinElapsed=0;spinMode=controls.turbo?'fast':'normal';spinStopTimes=[];clearContainer(winCounter);idleSymbols();cabinet.setControls({busy:true});cue('jftw-spinButton');cue('spinStart');
    board.forEach((column,c)=>startMotionColumn(c,column));onCue('reel-motion-start',{mode:spinMode,...SPIN_PRESENTATION[spinMode]});
    if(feature)cue('fsCountDown');
  }
  function setControls(next){
    const before=controls;controls={...controls,...next};audio.setEnabled(controls.sound);audio.setMusicEnabled(controls.music!==false);audio.setEffectsEnabled(controls.effects!==false);
    if(Number.isSafeInteger(next.wagerMinor)&&next.wagerMinor>0&&next.wagerMinor!==wagerMinor){wagerMinor=next.wagerMinor;updateJackpots();}
    if(controls.busy&&!before.busy)startSpin();
    cabinet.setControls({busy:controls.busy,auto:controls.auto,fast:controls.turbo});
    modals.setControls({reducedMotion:controls.reducedMotion,paused:controls.busy});
    if(next.intro!==undefined)showIntro(next.intro);
  }
  async function landRound(round,token){
    const config=settings.reelSetConfig[round.featureBefore?'FREESPIN':'BASIC'][controls.turbo?'QUICK_SPIN':'SPIN'];
    for(const [column,row]of round.money.collectors)sceneEffects.trackCollector(`${spinSerial}:incoming:${column}:${row}`,{parent:reelSpace,column,position:()=>valid(token)?{x:(column-2.5)*160,y:cellPosition(column,row,round.rows).y+(columns[column]?.y??0)+(round.rows===6?-160:0)}:null,isMoving:()=>spinning&&!columns[column]?.landed});
    const profile=SPIN_PRESENTATION[spinMode],minTime=profile.minimumMs;
    if(!await wait(Math.max(0,minTime-spinElapsed),token))return false;
    if(round.rows!==rows){renderBoard(round.board);theme(round.featureBefore,round.rows)}
    const delay=profile.stopSpacingMs,settles=[];
    for(let c=0;c<6;c++){
      if(!valid(token))return false;
      const anticipation=round.presentation?.excitement?.find(item=>item.reel===c);
      if(anticipation){
        anticipatingReel=c;
        const level=anticipation.level,clip=`bg_excitement_loop_${rows===6?'6x6':'6x4'}`;
        for(const effect of [excitementBack,excitementFront]){effect.position.set((c-2.5)*160,rows===6?-160:0);effect.visible=true;play(effect,clip,true)}
        const highlighted=new Set(anticipation.symbolPositions.map(([col,row])=>cellKey(col,row)));
        for(const[key,cell]of cells)if(cell.column<c)play(cell.actor,highlighted.has(key)?'idle':'dimmed',false);
        cue(`bigWinExcitement${level}`);onCue('anticipation',{reel:c,level,symbolPositions:anticipation.symbolPositions});
        if(!await wait((config.excitementConfig.accelerationDuration+config.excitementConfig.decelerationDuration)*1000,token))return false;
        excitementBack.visible=excitementFront.visible=false;anticipatingReel=null;cue(`bigWinExcitementEnd${level}`);
      }
      settles.push(settleColumn(c,round.board[c],token));spinStopTimes.push({column:c,elapsed:spinElapsed});cue('reelBounce',{column:c});
      sceneEffects.releaseColumn(c);
      for(const cell of round.board[c]){if(cell.symbol===1)cue('wildLand');if(cell.symbol===2)cue('collectLand');if(cell.symbol===30){cue(cell.prize?'moneyJackpotLand':'moneyLand');if(cell.prize)jackpotCue(cell.prize,'attention')}if(cell.symbol>=20&&cell.symbol<=22)cue('tokenAttention');}
      if(round.money.collectors.length && c===4){cue('collectSpinsBy');}
      if(c<5&&!await wait(delay,token))return false;
    }
    board=round.board;spinning=false;for(const column of columns)delete column.landed;cabinet.setControls({busy:false});cue('spinComplete');await Promise.all([wait(profile.settleMs,token),...settles]);if(!valid(token))return false;motionClockRunning=false;onCue('reel-motion-complete',{mode:spinMode,elapsed:spinElapsed,stops:spinStopTimes});idleSymbols();return true;
  }
  async function collectMoney(round,token){
    if(!round.money.awardMinor)return;
    cue('moneyCollectStart');onCue('money-collection',{...round.money});
    for(const prize of new Set(round.money.cells.map(([c,r])=>round.board[c][r].prize).filter(Boolean)))jackpotCue(prize,'win');
    for(const [c,r]of round.money.collectors){
      const collector=cells.get(cellKey(c,r));play(collector.actor,'pre_collect_money',false);
      if(!await wait(400,token))return;
      const motions=round.money.cells.map(async([mc,mr])=>{
        const source=cells.get(cellKey(mc,mr));play(source.actor,'win',false);
        const dot=native.sprite('moneyCollectParticle');dot.blendMode=BLEND_MODES.ADD;dot.scale.set(.35);effects.addChild(dot);transients.add(dot);
        const start=source.holder.position,end=collector.holder.position;
        await animate(controls.turbo?300:700,t=>{dot.position.set(start.x+(end.x-start.x)*ease(t),start.y+(end.y-start.y)*ease(t)-Math.sin(t*Math.PI)*90);dot.alpha=1-t*.5},token);remove(dot);
      });
      await Promise.all(motions);if(!valid(token))return;
      await clipOnce(collector.actor,controls.turbo?'collect_money_skipped':'collect_money',token);
      const count=new Container();effects.addChild(count);transients.add(count);count.position.copyFrom(collector.holder.position);replaceAmount(count,round.money.totalMinor,{small:true,maxWidth:145,scale:.75});await wait(400,token);remove(count);
    }
    cue('moneyCollectEnd');
  }
  async function chestClip(id,clip,token,after){const pot=potActors.get(id),playing=clipOnce(pot,clip,token,after);onCue('gem-pile-animation',{feature:id,clip,level:potLevels.get(id),count:potCounters.get(id)});return playing;}
  async function flyToken(id,cell,token){
    const original=cells.get(cellKey(...cell));play(original.actor,'tokens_fly',false);
    const origin=world.toLocal(original.holder.getGlobalPosition()),end=world.toLocal(potActors.get(id).getGlobalPosition());
    await Promise.all(Array.from({length:NATIVE_GEMS.flyersPerToken},async(_,i)=>{
      const start={x:origin.x+Math.floor(Math.random()*141)-70,y:origin.y+Math.floor(Math.random()*141)-70},flight=gemFlight(start,end,i%2===0?-1:1),gem=native.sprite(GEM[id]);gemFlightLayer.addChild(gem);transients.add(gem);gem.position.copyFrom(start);
      const stop=particles.gemTrail(gemTrailLayer,{texture:{giantReels:'purpleParticle',multiCollect:'redParticle',cashReel:'blueParticle'}[id],position:()=>gem.destroyed?null:gem.position}),flightId=`${token}:${spinSerial}:${cell.join(':')}:${i}`,duration=gemPresentationDuration(flight.duration),started=performance.now();cue('tokenTrailStart');onCue('gem-flight',{flightId,feature:id,cell,side:i%2===0?-1:1,texture:GEM[id],sourceDuration:flight.duration,duration});
      try{if(await animate(duration,t=>gem.position.copyFrom(flight.point(t)),token,{scaleWithTurbo:false})){cue('tokenGemHitChest');onCue('gem-flight-complete',{flightId,feature:id,duration,elapsedMs:performance.now()-started});}}finally{stop();remove(gem);}
    }));
  }
  async function collectTokens(round,token){
    await Promise.all(groupGemTokens(round.tokens).map(async group=>{
      await Promise.all(group.positions.map(cell=>flyToken(group.feature,cell,token)));if(!valid(token))return;
      const id=group.feature,level=potLevels.get(id);cue('featureCollect');if(!await chestClip(id,`collect_${level}`,token,`idle_${level}`))return;
      const next=advanceGemPile({level,count:potCounters.get(id)});potCounters.set(id,next.count);
      if(next.raised){potLevels.set(id,next.level);cue('featureCollectLevelUp');if(!await chestClip(id,`lvl_up_to_${next.level}`,token,`idle_${next.level}`))return;}
      persistPiles();onCue('gem-pile',{feature:id,...pileSnapshot()[id],tokens:group.positions.length});
    }));
    if(valid(token)&&!feature){const minimum=Math.min(...potLevels.values());if(minimum>=2)cue('mainAmbience2');if(minimum>=3)cue('mainAmbience3');if(minimum>=4)cue('dummyLoop');}
  }
  async function triggerPiles(active,token){
    await Promise.all(active.map(async id=>{while(valid(token)&&potLevels.get(id)<4){const next=potLevels.get(id)+1;potLevels.set(id,next);potCounters.set(id,0);cue('featureCollectLevelUp');if(!await chestClip(id,`lvl_up_to_${next}`,token,`idle_${next}`))return;}if(!valid(token))return;cue('featureTriggered');if(await chestClip(id,'lvl_up_to_5',token,'idle_5')){potLevels.set(id,5);persistPiles();}}));return valid(token);
  }
  async function activatePile(id,token){
    if(potLevels.get(id)!==5)return;
    const pot=potActors.get(id),listener={event:(_entry,event)=>{if(event.data.name==='+3_spins')cue('chestActivation');}};pot.state.addListener(listener);
    try{if(await chestClip(id,'lvl_up_to_6',token,'idle_6')){potLevels.set(id,6);persistPiles();}}finally{pot.state.removeListener(listener);}
  }
  async function initialGemOnboarding(token){
    const account=pileAccount??'unscoped',key=pileStorageKey?`${pileStorageKey}:onboarding`:null;if(tutorialSeen.has(account))return;
    if(key&&presentationStorage)try{if(presentationStorage.getItem(key)==='true'){tutorialSeen.add(account);return;}}catch{onCue('presentation-storage-unavailable');}
    const tokens=board.flatMap((column,c)=>column.flatMap((cell,r)=>TOKEN_FEATURES[cell.symbol]?[{feature:TOKEN_FEATURES[cell.symbol],cell:[c,r]}]:[])),groups=groupGemTokens(tokens);onCue('initial-gem-onboarding',{features:groups.map(group=>group.feature),tokenCount:tokens.length});
    await Promise.all(groups.map(async group=>{const id=group.feature;potLevels.set(id,0);potCounters.set(id,0);play(potActors.get(id),'idle_0',true);await Promise.all(group.positions.map(cell=>flyToken(id,cell,token)));if(!valid(token))return;cue('featureCollect');if(!await chestClip(id,'collect_0',token,'idle_0'))return;potLevels.set(id,1);cue('featureCollectLevelUp');if(!await chestClip(id,'lvl_up_to_1',token,'idle_1'))return;potLevels.set(id,feature?.active.includes(id)?6:1);potCounters.set(id,0);play(potActors.get(id),`idle_${potLevels.get(id)}`,true);}));
    if(!valid(token))return;tutorialSeen.add(account);persistPiles();if(key&&presentationStorage)try{presentationStorage.setItem(key,'true');}catch{onCue('presentation-storage-unavailable');}onCue('initial-gem-onboarding-complete',{features:groups.map(group=>group.feature)});
  }
  async function countUp(parent,target,ms,token,options={}){let previous=-1;await animate(ms,t=>{const value=Math.round(target*t);if(value!==previous){replaceAmount(parent,value,options);previous=value}},token);if(valid(token))replaceAmount(parent,target,options)}
  async function presentWin(round,token){
    if(!round.winMinor)return;
    const stage=classifyWin(round.winMinor,round.wagerMinor,settings);if(!stage)return;
    const winners=new Set(round.wins.flatMap(win=>win.cells.map(([c,r])=>cellKey(c,r))));
    for(const[key,cell]of cells){if(winners.has(key)){play(cell.actor,stage.name==='Micro'?'micro_win':'initial_win',false);const box=native.sprite('winHighlightBox');box.position.copyFrom(cell.holder.position);box.blendMode=BLEND_MODES.ADD;effects.addChild(box);transients.add(box)}else if(cell.actor.skeleton.data.findAnimation('dimmed'))play(cell.actor,'dimmed',false)}
    const nativePreWin=stage.big&&round.wins.reduce((total,win)=>total+win.winMinor,0)>=15*round.wagerMinor;
    if(nativePreWin){cue('preBigWin');await sceneEffects.preBigWin({groups:round.wins.map(win=>win.cells),rows,parent:effects,screenParent:screenEffects,world,layout,animate:(ms,draw)=>animate(ms,draw,token),shake:delta=>{reelGroup.y=layout.reel.y+delta}});if(!valid(token))return;}
    const number=new Container();let bigLayer;
    if(stage.big){bigLayer=new Container();bigLayer.position.set(layout.cx,layout.cy+400*layout.scale);bigLayer.scale.set(layout.scale*(layout.portrait?1.2:1.3));overlay.addChild(bigLayer);transients.add(bigLayer);const fader=new Graphics();fader.beginFill(2441065).drawRect(-2000,-2000,4000,4000).endFill();fader.blendMode=BLEND_MODES.MULTIPLY;bigLayer.addChild(fader);number.y=-100;bigLayer.addChild(number)}else{winCounter.addChild(number);number.y=-50;}
    onCue('win',{kind:stage.name,winMinor:round.winMinor});
    if(stage.big){
      if(!nativePreWin)cue('preBigWin');
      const banner=actor(bigLayer,'bigWinSequence',null,'01_bigwin_appear',false);banner.y=-220;
      const particleLayer=new Container();bigLayer.addChildAt(particleLayer,0);
      const stopCoins=particles.fountain(particleLayer);let stopGems=()=>{};
      cue('BIG_WIN_COUNTUP_START');
      const stages=Object.keys(BIG_CLIPS).slice(0,Object.keys(BIG_CLIPS).indexOf(stage.name)+1);let from=0;
      for(let i=0;i<stages.length;i++){
        const kind=stages[i],next=stages[i+1],target=next?Math.min(round.winMinor,Math.ceil(settings.bwWinLevels[next].ratioMin*round.wagerMinor)):round.winMinor;
        if(kind==='Megawin')stopGems=particles.fountain(particleLayer,{gemRain:true});
        play(banner,`${BIG_CLIPS[kind]}_appear`,false);onCue('win-stage',{kind,fromMinor:from,toMinor:target});
        await animate(settings.bwWinLevels[kind].displayTime,t=>replaceAmount(number,Math.round(from+(target-from)*t),{big:true,maxWidth:1000,scale:stage.toScale}),token);if(!valid(token))return;
        finishClip(banner);play(banner,`${BIG_CLIPS[kind]}_idle`,true);from=target;
      }
      cue(`BIG_WIN_DONE${stage.name}`);await wait(1500,token);stopCoins();stopGems();remove(bigLayer);excitementBack.visible=excitementFront.visible=false;
    }else{
      cue(`${stage.name}${round.featureBefore?'FREESPIN':'BASIC'}`);await countUp(number,round.winMinor,stage.time,token,{maxWidth:850,scale:stage.toScale});if(stage.name==='Medium'||stage.name==='Large')particles.explosion(frameLayer,{texture:stage.name==='Medium'?'mediumWinParticle':'largeWinParticle'});await wait(stage.displayTime,token);
    }
    for(const win of round.wins){if(!valid(token))return;const boxes=[];for(const [c,r]of win.cells){const cell=cells.get(cellKey(c,r));play(cell.actor,'cycle_win',true);const box=transientActor(effects,'winbox',null,'winbox_1',true);box.position.copyFrom(cell.holder.position);boxes.push(box)}await wait(800,token);boxes.forEach(remove)}
    for(const object of [...transients])if(object instanceof Sprite)remove(object);idleSymbols();
    if(valid(token))await animate(250,t=>{winCounter.alpha=1-t},token);clearContainer(winCounter);winCounter.alpha=1;
  }
  async function onboarding(active,token){
    cue('fsOnboardingStart');
    for(const id of FEATURE_ORDER.filter(f=>active.includes(f))){
      activeOnboarding=id;const [start,end]=FEATURE_CUES[id];cue(start);onCue('feature-onboarding',{feature:id,rows});
      if(id==='giantReels'){
        const ms=play(frame,`${layout.orientation}_extension`,false);play(reelBG,'extension',false);
        await animate(ms,t=>cabinet.setExpansion(Math.max(0,Math.min(1,(t*ms/1000-.3333)))),token,{scaleWithTurbo:false});if(!valid(token))return;
        // Before the next server outcome exists, the spinning strip repeats only already visible symbols.
        if(rows===4)renderBoard(board.map(column=>[column[0],...column,column.at(-1)]));theme(feature,6);
      }else if(id==='multiCollect'){
        const a=transientActor(frameLayer,'multipleCollectOnboarding',null,rows===6?'6x6':'6x4');a.scale.x=COLUMN_SPACING_SCALE;await wait(duration('multipleCollectOnboarding',rows===6?'6x6':'6x4'),token);remove(a);
      }else{
        const a=transientActor(frameLayer,'goldenReelOnboarding',null,`${rows===6?'6x6':'6x4'}_reel_1`);a.scale.x=COLUMN_SPACING_SCALE;await wait(duration('goldenReelOnboarding',`${rows===6?'6x6':'6x4'}_reel_1`),token);remove(a);
      }
      cue(end);if(!valid(token))return;await activatePile(id,token);activeOnboarding=null;if(!valid(token))return;
    }
  }
  async function featureAnnouncement(active,token){
    const clip=featureCombination(active),splash=transientActor(frameLayer,'freeSpinWinPopup',null,clip);
    cue('fireworkRocket');await wait(duration('freeSpinWinPopup',clip),token);remove(splash);return valid(token);
  }
  async function featureIntro(active,count,token,{added=false}={}){
    const introRoot=new Container();frameLayer.addChild(introRoot);transients.add(introRoot);bind(introRoot,frame,'fs_intro',{scale:false});syncBindings();
    const intro=actor(introRoot,'introSpine',null,'appearing',false);
    active=FEATURE_ORDER.filter(id=>active.includes(id));
    const cards=new Container(),cardIds={giantReels:'introGiantReels',multiCollect:'introMultiCollect',cashReel:'introCashReel'};
    introRoot.addChild(cards);
    const cardSprites=active.map(id=>native.sprite(`${cardIds[id]}${active.length===1?'Stacked':''}`));
    const positions=featureIntroPositions(cardSprites.map(card=>card.height));cardSprites.forEach((card,i)=>{card.y=positions.cards[i];cards.addChild(card)});
    onCue('feature-intro',{active,count,added,positions});
    const title=text(active.length>1?english.freeSpinsIntro2:english.freeSpinsIntro1,44);title.position.set(0,positions.title);if(title.width>700)title.scale.set(700/title.width);introRoot.addChild(title);
    const n=text(`${added?'+':''}${count} ${english.common_freeSpins}`,80);n.position.set(0,positions.number);introRoot.addChild(n);
    const promo=new Container(),prefix=text('COLLECT',40),suffix=text('FOR MORE REWARDS!',40);let cursor=0;prefix.anchor.x=0;prefix.x=cursor;promo.addChild(prefix);cursor+=prefix.width+12;
    for(const id of ['blueGem','purpleGem','redGem']){const gem=native.sprite(id);gem.scale.set(.75);gem.anchor.x=0;gem.x=cursor;promo.addChild(gem);cursor+=gem.width;}
    suffix.anchor.x=0;suffix.x=cursor+12;promo.addChild(suffix);cursor+=suffix.width+12;promo.pivot.x=cursor/2;promo.y=positions.promo;introRoot.addChild(promo);
    try{
      for(const item of [cards,title,n,promo])item.alpha=0;
      await Promise.all([wait(duration('introSpine','appearing'),token),animate(1000,t=>{for(const item of [cards,title,n,promo])item.alpha=t},token)]);if(!valid(token))return false;
      finishClip(intro);play(intro,'idle',true);if(!await requireContinue(added?'feature-intro':'bonus-intro',token))return false;
      return await clipOnce(intro,'dissapearing',token,null);
    }finally{remove(introRoot)}
  }
  async function bonusIntro(round,token){
    cue('FreespinIntroIn.enter');onCue('bonus-intro',{active:round.featureAfter.active});
    if(!await triggerPiles(round.featureAfter.active,token))return;
    if(!await featureAnnouncement(round.featureAfter.active,token))return;
    if(!await featureIntro(round.featureAfter.active,round.bonusAwarded,token))return;
    const priorRows=rows;theme(round.featureAfter,priorRows);cue('FreespinIntroOut.enter');freeSpinLayers(round.featureAfter);await onboarding(round.featureAfter.active,token);
  }
  async function bonusUpdate(round,token){
    if(!round.bonusAdded)return;onCue('bonus-added',{count:round.bonusAdded,active:round.featureAfter?.active});
    const added=round.tokens.filter(t=>t.activated).map(t=>t.feature);
    if(added.length){
      cue('fsNewFeaturePresentation.enter');if(!await triggerPiles(added,token))return;if(!await featureAnnouncement(added,token))return;fsTotal.visible=false;
      try{if(!await featureIntro(added,round.bonusAdded,token,{added:true}))return;feature=round.featureAfter;await onboarding(added,token);if(!valid(token))return;cue('newFeatureIntro.leaveNode');freeSpinLayers(round.featureAfter);}finally{fsTotal.visible=!!feature;}
    }else{const retriggered=[...new Set(round.tokens.filter(item=>item.retriggered).map(item=>item.feature))];await Promise.all(retriggered.map(id=>chestClip(id,'fs_retrigger',token,'idle_6')));if(!valid(token))return;cue('extraFSPopup.enter');const popup=transientActor(frameLayer,'fsReTriggerPopup','+3',rows===6?'6x6':'6x4');await wait(duration('fsReTriggerPopup',rows===6?'6x6':'6x4'),token);remove(popup);}
  }
  async function bonusOutro(round,token){
    cue('freeSpinEnd');await wait(800,token);if(!valid(token))return;cue('FreespinOutroIn.enter');onCue('bonus-summary',{winMinor:round.featureBefore.totalWinMinor+round.winMinor});
    if(!await transitionFlash(()=>{background.parent.removeChild(background);stage.addChildAt(background,stage.getChildIndex(world)+1);summaryActive=true;},token))return;
    const originalLogo=native.sprite('logo_us');originalLogo.position.set(layout.cx,layout.cy-(layout.portrait?650:400)*layout.scale);originalLogo.scale.set((layout.portrait?2:1.5)*layout.scale);overlay.addChild(originalLogo);transients.add(originalLogo);
    const title=text(english.common_totalWin,120);title.position.set(layout.cx,layout.cy-150*layout.scale);title.scale.set(layout.scale*Math.min(1,800/title.width));overlay.addChild(title);transients.add(title);
    const total=round.featureBefore.totalWinMinor+round.winMinor,number=new Container();number.position.set(layout.cx,layout.cy+150*layout.scale);number.scale.set(layout.scale);overlay.addChild(number);transients.add(number);
    const options={big:true,scale:Math.min(6/String(total).length,2)},counting=total/round.wagerMinor>=settings.bwWinLevels.Bigwin.ratioMin;
    const particleLayer=new Container();particleLayer.position.set(layout.cx,layout.cy);particleLayer.scale.set(layout.scale);overlay.addChild(particleLayer);transients.add(particleLayer);
    let stopCoins=()=>{},stopGems=()=>{};
    try{
      if(counting){stopCoins=particles.fountain(particleLayer);stopGems=particles.fountain(particleLayer,{gemRain:true});summaryCounting=true;cue('summaryCountUp');await countUp(number,total,5000,token,options);summaryCounting=false;if(!valid(token))return;cue('summaryCountUpEnd');stopCoins();stopGems();}
      else replaceAmount(number,total,options);
      if(!await requireContinue('bonus-summary',token))return;
      remove(number);remove(title);remove(originalLogo);remove(particleLayer);if(!valid(token))return;
      cue('featureReset');const activated=FEATURE_ORDER.filter(id=>potLevels.get(id)>5);await Promise.all(activated.map(id=>chestClip(id,'back_to_mg',token,'idle_1')));if(!valid(token))return;for(const id of activated){potLevels.set(id,1);potCounters.set(id,0);}persistPiles();await transitionFlash(()=>{theme(null,4);restoreBackground();cue('FreespinOutroOut.enter');},token,{fadeInMs:0});
    }finally{stopCoins();stopGems();remove(number);remove(title);remove(originalLogo);remove(particleLayer);if(valid(token))restoreBackground();}
  }
  async function presentRound(round){
    if(destroyed)return false;if(presenting)throw Error('A result is already being presented');presenting=true;const token=generation;
    try{
      wagerMinor=round.wagerMinor;updateJackpots();if(!spinning)startSpin();
      if(!await landRound(round,token))return false;
      await collectMoney(round,token);if(!valid(token))return false;
      await collectTokens(round,token);if(!valid(token))return false;
      await presentWin(round,token);if(!valid(token))return false;
      if(round.bonusAwarded)await bonusIntro(round,token);else if(round.bonusAdded)await bonusUpdate(round,token);
      if(!valid(token))return false;if(round.bonusComplete)await bonusOutro(round,token);
      if(!valid(token))return false;
      feature=round.featureAfter;
      if(!feature&&round.rows===6)renderBoard(round.board.map(column=>column.slice(1,5)));
      theme(feature,feature?.active.includes('giantReels')?6:feature?round.rows:4);onCue('round-complete',{requestId:round.requestId,rows,feature:round.featureAfter});return true;
    }finally{if(valid(token)){presenting=false;controls.busy=false;cabinet.setControls({busy:false});}}
  }

  let intro, introClosing=false;
  function removeOpening(reset=false) {
    intro?.destroy();
    intro=null;
    world.alpha=hud.alpha=1;
    if(reset)introVisible=introClosing=false;
  }
  async function showIntro(visible=true) {
    if(visible) {
      if(introVisible)return;
      intro=createOpeningScreen(element,mediaManifest);
      introVisible=true;
      world.alpha=hud.alpha=0;
      onCue('intro',{visible:true});
      return;
    }
    if(!intro||introClosing)return;
    introClosing=true;
    const token=generation;
    try {
      const finished=await animate(360,t=>{
        intro.fade(t);
        world.alpha=hud.alpha=t;
      },token,{scaleWithTurbo:false});
      if(!finished||!valid(token))return;
      removeOpening();
      await initialGemOnboarding(token);
      if(valid(token)){introVisible=false;onCue('intro',{visible:false});}
    } finally { if(valid(token))introClosing=false; }
  }
  function ticker(){
    if(destroyed)return;const delta=Math.min(80,app.ticker.deltaMS);
    for(const a of actors)if(a.visible&&a.parent)a.update(delta/1000);
    islandBackground.update(delta,{reducedMotion:controls.reducedMotion});
    cabinet.update(delta,controls.reducedMotion);prizePanel.tick(delta,controls.reducedMotion);
    modals.update(delta);
    particles.update(delta);
    sceneEffects.update(delta);
    for(const item of [...animations]){if(!valid(item.token)){animations.delete(item);item.resolve(false);continue}item.elapsed+=delta;const p=Math.min(1,item.elapsed/item.total);item.draw(p);if(p===1){animations.delete(item);item.resolve(true)}}
    if(motionClockRunning)spinElapsed+=delta;if(spinning)updateReelMotion(delta);
    syncFrameGeometry();
  }
  app.ticker.add(ticker);resize();setControls({});app.start();
  const unlock=()=>void audio.unlock();element.addEventListener('pointerdown',unlock,{passive:true});globalThis.addEventListener('keydown',unlock,{passive:true});
  cue('PostInitGame.enter');
  function destroy(){if(destroyed)return;cancel();destroyed=true;abort.abort();observer.disconnect();element.removeEventListener('pointerdown',unlock);globalThis.removeEventListener('keydown',unlock);audio.destroy();particles.destroy();sceneEffects.destroy();islandBackground.destroy();cabinet.destroy();prizePanel.destroy();app.stop();app.destroy(true,{children:true,texture:false,baseTexture:false});actors.clear();transients.clear();bindings.length=0;cells.clear();columns.length=0;native.destroy();if(impactFont)document.fonts.delete(impactFont);}
  const boundsOf=(object,local=false)=>{if(!object||object.destroyed)return null;const b=local?object.getLocalBounds():object.getBounds();return {x:b.x,y:b.y,width:b.width,height:b.height};};
  function diagnosticSnapshot(){return {
    rows,feature,spinning,presenting,summaryActive,displayWagerMinor:wagerMinor,actors:actors.size,bindings:bindings.length,transients:transients.size,particles:particles.activeCount,particleTextures:particles.textureCounts,
    environment:islandBackground.diagnostics,
    cabinet:cabinet.diagnostics,
    informationPanel:modals.diagnostics,
    presentationLayout:{cabinetFit:layout?.reel.scale,lowerRow:layout?.lowerRow},
    renderedBoard:board.map(column=>column.map(cell=>({...cell}))),
    reelMotion:{mode:spinMode,...SPIN_PRESENTATION[spinMode],elapsed:spinElapsed,stops:spinStopTimes,columns:Array.from({length:6},(_,c)=>({...((motionColumns[c]&&motionSnapshot(motionColumns[c]))??motionSnapshots[c]??{moving:false,positions:[]}),columnY:columns[c]?.y??0}))},
    geometry:{logo:boundsOf(logo),cabinet:boundsOf(cabinet.display),cabinetLocal:boundsOf(cabinet.display,true),glass:boundsOf(mask),jackpots:boundsOf(jackpots),jackpotsLocal:boundsOf(jackpots,true),controls:layout?.controlVisuals},
    gemFlights:{aboveCabinet:gemFlightLayer.parent===world&&world.getChildIndex(gemFlightLayer)>world.getChildIndex(reelGroup),masked:!!gemFlightLayer.mask||!!gemTrailLayer.mask||!!world.mask},
    openingDimmer:intro?.diagnostics??{visible:false,alpha:0,bounds:null,logoBounds:null,cardsAlpha:0,behindCards:false},
    tokenBounds:[...cells.values()].filter(item=>item.cell.symbol>=20&&item.cell.symbol<=22).map(item=>({column:item.column,row:item.row,symbol:item.cell.symbol,bounds:boundsOf(item.actor)})),
    collectionAnchors:Object.fromEntries(FEATURE_ORDER.map(id=>[id,{...pileSnapshot()[id],...potActors.get(id).collectionTiming}])),fx:sceneEffects.diagnostics,loadedSpines:native.skeletons.size,nativeClips:[...actors].filter(actor=>actor.visible&&actor.alpha>0&&actor.parent).map(actor=>({id:actor.nativeId,clip:actor.state.getCurrent(0)?.animation.name})),audioActive:audio.activeCount,audioLoops:audio.activeLoops,audioCategories:audio.categories,
  };}
  return {showState,presentRound,setControls,resize,destroy,showIntro,unlockAudio:()=>audio.unlock(),playMenuSound:()=>audio.dispatch('MenuButton'),quickStop,continue:continuePresentation,skipPresentation:quickStop,get layout(){return layout},get presenting(){return presenting},get introVisible(){return introVisible},get diagnostics(){return diagnosticSnapshot();}};
}
