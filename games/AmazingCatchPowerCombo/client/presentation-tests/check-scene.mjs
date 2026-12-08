import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright-core';
import {spawn} from 'node:child_process';
import {initialBoard,resolveBoard} from '../../server/engine.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url)),publicRoot=path.join(root,'client/public');
const output=path.resolve(process.argv[2]??path.join(root,'.local/presentation-checks'));await mkdir(output,{recursive:true});
const bundle=(await build({stdin:{contents:`export {createScene} from './client/src/scene.mjs'; export {withGameBranding} from './client/src/branding.mjs'; export {FISH_SYMBOLS} from './client/src/fish-symbols.mjs'; export {loadNativeResources} from './client/src/native-resources.mjs'; export {Application,Container,Sprite,Text,Assets} from 'pixi.js';`,resolveDir:root,sourcefile:'native-presentation-fixture.mjs'},bundle:true,format:'esm',write:false,logLevel:'warning'})).outputFiles[0].text;
const fixtureHtml=`<html><body style="margin:0"><div id="game" style="position:relative;width:100vw;height:100vh"></div><script type="module">
import {createScene,withGameBranding,FISH_SYMBOLS,loadNativeResources,Application,Container,Sprite,Text,Assets} from '/scene.mjs';
window.fixtureLibrary={FISH_SYMBOLS,loadNativeResources,Application,Container,Sprite,Text};
window.mediaManifest=withGameBranding(await(await fetch('/original/manifest.json')).json(),'/original',location.href);
window.cues=[];window.allCues=[];window.fishDrawProof=[];window.fishTraceSeen=new WeakSet();window.fishTraceFrame=0;
const fishUrls=new Map(FISH_SYMBOLS.map(item=>[new URL(window.mediaManifest.textures['sym_'+String(item.id).padStart(2,'0')].url,location.href).href,item.id]));
const renderSprite=Sprite.prototype._render;Sprite.prototype._render=function(renderer){
  if(window.fishTraceMode){const entry=[...fishUrls].find(([url])=>Assets.get(url)?.baseTexture===this.texture?.baseTexture),url=entry?.[0],id=entry?.[1];if(id){let node=this.parent,spine=false;while(node){if(node.nativeId){spine=true;break;}node=node.parent;}
    if(!spine){window.fishTraceInitialFrame??=window.fishTraceFrame;const fresh=!window.fishTraceSeen.has(this);window.fishTraceSeen.add(this);const recycled=fresh&&window.fishTraceFrame>window.fishTraceInitialFrame;window.fishDrawProof.push({mode:window.fishTraceMode,id,recycled,url,rotation:this.texture.rotate,frame:window.fishTraceFrame});}
  }}return renderSprite.call(this,renderer);
};
function traceFrame(){window.fishTraceFrame++;requestAnimationFrame(traceFrame)}requestAnimationFrame(traceFrame);
window.scene=await createScene(document.querySelector('#game'),{mediaManifest:window.mediaManifest,presentationStorage:{getItem:key=>{if(window.storageBroken)throw Error('isolated unavailable storage');return localStorage.getItem(key)},setItem:(key,value)=>{if(window.storageBroken)throw Error('isolated unavailable storage');localStorage.setItem(key,value)}},onCue:(name,data)=>{const cue={name,data,at:performance.now()};window.cues.push(cue);window.allCues.push(cue);if(name==='continue-required'&&window.autoContinue!==false)setTimeout(()=>window.scene.continue(),20)}});window.ready=true;
</script></body></html>`;
const server=createServer(async(req,res)=>{try{
  if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end(fixtureHtml);return}
  if(req.url==='/favicon.ico'){res.writeHead(204);res.end();return}
  if(req.url==='/scene.mjs'){res.setHeader('Content-Type','text/javascript');res.end(bundle);return}
  const file=path.resolve(publicRoot,'.'+new URL(req.url,'http://localhost').pathname);if(!file.startsWith(publicRoot+path.sep))throw Error('Path outside original media');
  res.setHeader('Content-Type',({'.json':'application/json','.png':'image/png','.ttf':'font/ttf','.woff2':'font/woff2','.opus':'audio/ogg'})[path.extname(file)]??'text/plain');res.end(await readFile(file));
}catch(error){res.writeHead(404);res.end(error.message)}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH??'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
const errors=[];let cases=0;
async function recordRendering(page,file){
  const ffmpeg=spawn(process.env.FFMPEG_PATH??'C:/Users/Lctiv/AppData/Local/ms-playwright/ffmpeg-1011/ffmpeg-win64.exe',['-loglevel','error','-f','image2pipe','-vcodec','mjpeg','-framerate','25','-i','pipe:0','-an','-c:v','libvpx','-qmin','0','-qmax','50','-crf','8','-deadline','realtime','-cpu-used','8','-b:v','1M','-vf','pad=1280:720:0:0:black','-y',file],{windowsHide:true,stdio:['pipe','ignore','pipe']});let stderr='',failure;ffmpeg.stderr.on('data',value=>{stderr+=value;});ffmpeg.stdin.on('error',error=>{failure=error;});const finished=new Promise((resolve,reject)=>{ffmpeg.on('error',reject);ffmpeg.on('exit',code=>code===0?resolve():reject(Error(`Rendering recorder ${code}: ${stderr}`)));});
  finished.catch(()=>{});const cdp=await page.context().newCDPSession(page);let start,last,frame=0,stopped=false;
  cdp.on('Page.screencastFrame',event=>{void cdp.send('Page.screencastFrameAck',{sessionId:event.sessionId});if(failure)return;const now=event.metadata.timestamp??Date.now()/1000;start??=now;const target=Math.floor((now-start)*25);while(frame<=target){ffmpeg.stdin.write(last??Buffer.from(event.data,'base64'));frame++;}last=Buffer.from(event.data,'base64');});
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:85,maxWidth:1280,maxHeight:720,everyNthFrame:2});return async()=>{if(stopped)return;stopped=true;await cdp.send('Page.stopScreencast').catch(()=>{});await cdp.detach().catch(()=>{});ffmpeg.stdin.end();await finished;if(failure)throw failure;};
}
let stopRecording;
try{
  const page=await browser.newPage({viewport:{width:1280,height:720}}),videoEpoch=Date.now(),videoPath=path.join(output,'gem-chain-and-presentation.webm'),recordVideo=process.argv.includes('--record-video');if(recordVideo)stopRecording=await recordRendering(page,videoPath);page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
  await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>window.ready,null,{timeout:60000});
  const state={accountScope:'a'.repeat(64),board:initialBoard(),wagerMinor:100,balanceMinor:100000,feature:null,moneyPrizes:{mini:15,minor:40,major:200,mega:5000}};
  const fishOnly=process.argv.includes('--fish-only');let baseline,gemChainStart=0,gemChainEnd=0;
  const fishDefinitions=await page.evaluate(()=>window.fixtureLibrary.FISH_SYMBOLS),fishMovingProof=[];
  for(const fast of [false,true]){
    await page.evaluate(({state,fast})=>{window.scene.showState(state);window.scene.setControls({busy:false,turbo:fast,reducedMotion:false});window.fishTraceMode=fast?'fast':'normal';window.fishDrawProof=[];window.fishTraceSeen=new WeakSet();window.fishTraceInitialFrame=null;window.scene.setControls({busy:true});},{state,fast});
    await page.waitForFunction(()=>new Set(window.fishDrawProof.filter(item=>item.recycled).map(item=>item.id)).size===window.fixtureLibrary.FISH_SYMBOLS.length,null,{timeout:5000});
    const proof=await page.evaluate(()=>{window.fishTraceMode=null;return [...new Map(window.fishDrawProof.filter(item=>item.recycled).map(item=>[item.id,item])).values()];});
    for(const fish of fishDefinitions){const draw=proof.find(item=>item.id===fish.id);assert.ok(draw,`Recycled ${fish.name} is actually rendered`);assert.ok(draw.url.endsWith(fish.file));assert.equal(draw.rotation,0);}
    fishMovingProof.push({mode:fast?'fast':'normal',draws:proof});await page.screenshot({path:path.join(output,`new-fish-recycled-${fast?'fast':'normal'}.png`)});assert.equal(await page.evaluate(round=>window.scene.presentRound(round),resolveBoard({board:initialBoard(),wagerMinor:100},()=>1)),true);cases++;
  }
  baseline=await page.evaluate(()=>window.scene.diagnostics);
  if(!fishOnly){
  await page.evaluate(state=>window.scene.showState(state),state);await page.waitForTimeout(500);await page.screenshot({path:path.join(output,'desktop.png')});
  await page.click('#game',{position:{x:10,y:10}});await page.waitForFunction(()=>window.scene.diagnostics.audioActive>0);
  const musicBefore=await page.evaluate(()=>window.scene.diagnostics.audioLoops);
  await page.evaluate(state=>window.scene.showState(state,{preserveAudio:true}),state);
  assert.deepEqual(await page.evaluate(()=>window.scene.diagnostics.audioLoops),musicBefore);cases++;
  await page.evaluate(()=>{window.cues=[];window.scene.showIntro(true)});assert.ok((await page.evaluate(()=>window.scene.diagnostics.nativeClips)).some(item=>item.id==='featureSplash'&&item.clip==='desktop'));
  const dimmer=await page.evaluate(()=>window.scene.diagnostics.openingDimmer);assert.equal(dimmer.visible,true);assert.equal(dimmer.behindCards,true);assert.equal(dimmer.cardsAlpha,1);assert.equal(dimmer.alpha,.68);assert.deepEqual(dimmer.bounds,{x:0,y:0,width:1280,height:720});await page.screenshot({path:path.join(output,'startup.png')});await page.evaluate(()=>window.scene.continue());await page.waitForTimeout(400);assert.equal(await page.evaluate(()=>window.scene.introVisible),true);assert.equal(await page.evaluate(()=>window.cues.some(item=>item.name==='intro'&&!item.data.visible)),false);
  await page.waitForFunction(()=>window.cues.some(item=>item.name==='intro'&&!item.data.visible));assert.equal(await page.evaluate(()=>window.scene.introVisible),false);cases++;
  baseline=await page.evaluate(()=>window.scene.diagnostics);
  for(let i=0;i<25;i++)await page.evaluate(state=>window.scene.showState(state),state);
  const rebuilt=await page.evaluate(()=>window.scene.diagnostics);assert.equal(rebuilt.actors,baseline.actors);assert.equal(rebuilt.bindings,baseline.bindings);assert.equal(rebuilt.transients,0);
  for(const fast of [false,true]){
    await page.evaluate(({state,fast})=>{window.scene.showState(state);window.scene.setControls({busy:false,turbo:fast,reducedMotion:false});window.cues=[]},{state,fast});
    const result=resolveBoard({board:initialBoard(),wagerMinor:100},()=>1),presenting=page.evaluate(round=>window.scene.presentRound(round),result);
    await page.waitForFunction(()=>window.scene.diagnostics.reelMotion.columns[0].recycled>=1&&window.scene.diagnostics.reelMotion.columns[0].moving);
    const motion=await page.evaluate(async()=>{let before=window.scene.diagnostics.reelMotion.columns[0];for(let i=0;i<12;i++){await new Promise(requestAnimationFrame);const after=window.scene.diagnostics.reelMotion.columns[0];if(after.recycled>before.recycled)return {before,after};before=after;}throw Error('No native holder recycle observed');});
    const before=new Map(motion.before.positions.map(p=>[p.id,p.y])),deltas=motion.after.positions.map(p=>p.y-before.get(p.id));assert.ok(deltas.some(d=>d<0));assert.ok(deltas.some(d=>d>0));assert.equal(motion.before.containerY,0);assert.equal(motion.after.containerY,0);assert.ok(motion.after.blurY>0);
    await page.screenshot({path:path.join(output,`spin-${fast?'fast':'normal'}.png`)});assert.equal(await presenting,true);const final=await page.evaluate(()=>window.scene.diagnostics);assert.deepEqual(final.renderedBoard,result.board);assert.equal(final.reelMotion.mode,fast?'fast':'normal');assert.equal(final.reelMotion.symbolsPerSecond,fast?20:10);assert.equal(final.reelMotion.stops.length,6);assert.ok(final.reelMotion.elapsed>=(fast?300:1300)&&final.reelMotion.elapsed<(fast?700:1800));assert.ok(final.reelMotion.columns.every(c=>!c.moving&&c.columnY===0));cases++;
  }
  await page.evaluate(state=>{window.scene.showState(state);window.scene.setControls({busy:false,turbo:false,reducedMotion:false});window.scene.setControls({busy:true})},state);await page.waitForFunction(()=>window.scene.diagnostics.reelMotion.columns[0].moving);await page.evaluate(state=>window.scene.showState(state),state);assert.ok((await page.evaluate(()=>window.scene.diagnostics.reelMotion.columns)).every(c=>!c.moving&&c.columnY===0));assert.equal(await page.evaluate(()=>window.scene.diagnostics.actors),baseline.actors);cases++;
  await page.evaluate(()=>window.scene.showIntro(true));await page.evaluate(state=>window.scene.showState(state),state);assert.equal(await page.evaluate(()=>window.scene.diagnostics.openingDimmer.visible),false);assert.equal(await page.evaluate(()=>window.scene.introVisible),false);cases++;
  const pacingState={...state,accountScope:'e'.repeat(64)},pacedGems=initialBoard();pacedGems[0][2]={symbol:21};pacedGems[2][2]={symbol:20};pacedGems[4][2]={symbol:22};
  for(const fast of [false,true]){
    await page.evaluate(({state,fast})=>{window.scene.showState(state);window.scene.setControls({busy:false,turbo:fast,reducedMotion:false});window.cues=[]},{state:pacingState,fast});
    const result=resolveBoard({board:pacedGems,wagerMinor:100},()=>1),presenting=page.evaluate(round=>window.scene.presentRound(round),result);
    await page.waitForFunction(()=>window.cues.filter(c=>c.name==='gem-flight').length===15);await page.waitForTimeout(450);assert.equal(await page.evaluate(()=>window.cues.filter(c=>c.name==='gem-flight-complete').length),0,'Gem collection must not inherit fast reel turbo scaling');assert.equal(await presenting,true);
    const cues=await page.evaluate(()=>window.cues),starts=cues.filter(c=>c.name==='gem-flight'),completed=cues.filter(c=>c.name==='gem-flight-complete');assert.equal(completed.length,15);assert.equal(new Set(completed.map(c=>c.data.feature)).size,3);
    for(const end of completed){const start=starts.find(c=>c.data.flightId===end.data.flightId),elapsed=end.at-start.at;assert.ok(start);assert.ok(start.data.duration>=1000&&start.data.duration<=1300);assert.ok(elapsed>=900&&elapsed<=1650);assert.ok(Math.abs(elapsed-end.data.elapsedMs)<5);}
    assert.deepEqual((await page.evaluate(()=>window.scene.diagnostics.renderedBoard)),result.board);cases++;
  }
  await page.evaluate(state=>{window.scene.showState(state);window.scene.setControls({busy:false,turbo:false,reducedMotion:false});window.cues=[]},pacingState);const skippedGems=page.evaluate(round=>window.scene.presentRound(round),resolveBoard({board:pacedGems,wagerMinor:100},()=>1));await page.waitForFunction(()=>window.cues.filter(c=>c.name==='gem-flight').length===15);await page.waitForTimeout(200);await page.evaluate(()=>window.scene.quickStop());assert.equal(await skippedGems,true);assert.ok((await page.evaluate(()=>window.cues.filter(c=>c.name==='gem-flight-complete'))).every(c=>c.data.elapsedMs<800));cases++;
  await page.evaluate(state=>{window.scene.showState(state);window.scene.setControls({reducedMotion:true})},state);
  const gemBoard=initialBoard(),gemIds=['giantReels','multiCollect','cashReel'];gemBoard[0][0]={symbol:21};gemBoard[1][0]={symbol:21};gemBoard[2][0]={symbol:20};gemBoard[3][0]={symbol:22};
  const initialCues=await page.evaluate(()=>window.allCues),emptyTutorial=initialCues.findIndex(c=>c.name==='initial-gem-onboarding');assert.equal(initialCues[emptyTutorial].data.tokenCount,0);assert.ok(initialCues.findIndex(c=>c.name==='initial-gem-onboarding-complete')<initialCues.findIndex(c=>c.name==='intro'&&!c.data.visible));
  const tutorialState={...state,accountScope:'d'.repeat(64),board:gemBoard};await page.evaluate(state=>{window.scene.showState(state);window.cues=[];window.scene.showIntro(true);window.scene.continue()},tutorialState);
  await page.waitForFunction(()=>window.cues.some(c=>c.name==='intro'&&!c.data.visible));const tutorialCues=await page.evaluate(()=>window.cues);for(const id of gemIds){assert.ok(tutorialCues.some(c=>c.name==='gem-pile-animation'&&c.data.feature===id&&c.data.clip==='collect_0'));assert.ok(tutorialCues.some(c=>c.name==='gem-pile-animation'&&c.data.feature===id&&c.data.clip==='lvl_up_to_1'));const pile=(await page.evaluate(()=>window.scene.diagnostics.gemPiles))[id];assert.equal(pile.level,1);assert.equal(pile.count,0);}assert.ok(tutorialCues.findIndex(c=>c.name==='initial-gem-onboarding-complete')<tutorialCues.findIndex(c=>c.name==='intro'&&!c.data.visible));cases++;
  await page.evaluate(state=>window.scene.showState(state),state);await page.evaluate(state=>{window.scene.showState(state);window.cues=[];window.scene.showIntro(true);window.scene.continue()},tutorialState);await page.waitForFunction(()=>window.cues.some(c=>c.name==='intro'&&!c.data.visible));assert.equal(await page.evaluate(()=>window.cues.some(c=>c.name==='initial-gem-onboarding')),false);cases++;await page.evaluate(state=>window.scene.showState(state),state);
  gemChainStart=(Date.now()-videoEpoch)/1000;
  for(let spin=1;spin<=12;spin++){
    await page.evaluate(first=>{window.cues=[];if(first)window.scene.setControls({reducedMotion:false,turbo:false});},spin===1);
    const growing=page.evaluate(round=>window.scene.presentRound(round),resolveBoard({board:gemBoard,wagerMinor:100},()=>1));
    if(spin===1){await page.waitForFunction(()=>['purpleParticle','redParticle','blueParticle'].every(id=>window.scene.diagnostics.particleTextures[id]>0));const flights=await page.evaluate(()=>window.cues.filter(c=>c.name==='gem-flight'));assert.equal(flights.length,20);assert.ok(Math.max(...flights.map(c=>c.at))-Math.min(...flights.map(c=>c.at))<100);await page.screenshot({path:path.join(output,'gem-flight-all-colors.png')});await page.evaluate(()=>window.scene.setControls({reducedMotion:true}));}
    assert.equal(await growing,true);const piles=await page.evaluate(()=>window.scene.diagnostics.gemPiles),level=1+Math.floor(spin/4),count=spin%4;
    for(const id of gemIds){assert.equal(piles[id].level,level);assert.equal(piles[id].count,count);assert.equal(piles[id].clip,`idle_${level}`);}
    const history=await page.evaluate(()=>window.cues.filter(c=>c.name==='gem-pile-animation'));for(const id of gemIds){assert.equal(history.filter(c=>c.data.feature===id&&c.data.clip.startsWith('collect_')).length,1);assert.ok(history.some(c=>c.data.feature===id&&c.data.clip===`collect_${1+Math.floor((spin-1)/4)}`));if(spin%4===0)assert.ok(history.some(c=>c.data.feature===id&&c.data.clip===`lvl_up_to_${level}`));}
    if(spin%4===0)await page.screenshot({path:path.join(output,`gem-piles-level-${level}.png`)});cases++;
  }
  await page.evaluate(state=>window.scene.showState(state),{...state,accountScope:'b'.repeat(64)});for(const pile of Object.values(await page.evaluate(()=>window.scene.diagnostics.gemPiles)))assert.equal(pile.level,1);
  await page.evaluate(state=>window.scene.showState(state),state);for(const pile of Object.values(await page.evaluate(()=>window.scene.diagnostics.gemPiles)))assert.equal(pile.level,4);cases++;
  await page.evaluate(state=>{window.storageBroken=true;window.scene.showState(state)}, {...state,accountScope:'c'.repeat(64)});assert.equal(await page.evaluate(round=>window.scene.presentRound(round),resolveBoard({board:gemBoard,wagerMinor:100},()=>1)),true);assert.ok((await page.evaluate(()=>window.cues)).some(c=>c.name==='presentation-storage-unavailable'));await page.evaluate(state=>{window.storageBroken=false;window.scene.showState(state)},state);cases++;
  await page.evaluate(()=>{window.autoContinue=false;window.cues=[]});const gemActivation=page.evaluate(round=>window.scene.presentRound(round),resolveBoard({board:gemBoard,wagerMinor:100},()=>0));
  await page.waitForFunction(()=>window.cues.some(c=>c.name==='continue-required'&&c.data.kind==='bonus-intro'));for(const pile of Object.values(await page.evaluate(()=>window.scene.diagnostics.gemPiles))){assert.equal(pile.level,5);assert.equal(pile.clip,'idle_5');}
  await page.screenshot({path:path.join(output,'gem-activation-before-onboarding.png')});await page.evaluate(()=>{window.autoContinue=true;window.scene.continue()});assert.equal(await gemActivation,true);
  const activationCues=await page.evaluate(()=>window.cues);for(const [id,end]of [['giantReels','reelsExpansionEnd'],['multiCollect','multiCollectEnd'],['cashReel','goldenReelEnd']]){const trigger=activationCues.findIndex(c=>c.name==='gem-pile-animation'&&c.data.feature===id&&c.data.clip==='lvl_up_to_5'),activation=activationCues.findIndex(c=>c.name==='gem-pile-animation'&&c.data.feature===id&&c.data.clip==='lvl_up_to_6');assert.ok(trigger>=0);assert.ok(activation>activationCues.findIndex(c=>c.name===end));assert.ok(activation>trigger);assert.equal((await page.evaluate(()=>window.scene.diagnostics.gemPiles))[id].level,6);}assert.equal(activationCues.filter(c=>c.name==='chestActivation').length,3);await page.screenshot({path:path.join(output,'gem-activation-special-mode.png')});cases++;
  gemChainEnd=(Date.now()-videoEpoch)/1000;
  const fixtures=[];
  const collect=initialBoard();collect[0][0]={symbol:30,moneyMinor:1500,prize:'mini'};collect[5][0]={symbol:2};fixtures.push(resolveBoard({board:collect,wagerMinor:100},()=>1));
  for(let mask=1;mask<8;mask++){
    const board=initialBoard();[21,20,22].forEach((symbol,index)=>{if(mask&(1<<index))board[index][0]={symbol}});fixtures.push(resolveBoard({board,wagerMinor:100},()=>0));
  }
  for(const fixture of fixtures){
    await page.evaluate(state=>window.scene.showState(state),state);
    const captureTrail=fixture===fixtures[0];if(captureTrail)await page.evaluate(()=>{window.scene.setControls({turbo:true,reducedMotion:false});window.cues=[]});
    const captureIntro=fixture.featureAfter?.active.length===3;
    if(captureIntro)await page.evaluate(()=>{window.autoContinue=false;window.cues=[]});
    const presenting=page.evaluate(round=>window.scene.presentRound(round),fixture);
    if(captureTrail){await page.waitForFunction(()=>window.cues.some(c=>c.name==='collector-trail-start'));assert.ok((await page.evaluate(()=>window.scene.diagnostics.fx)).activeTrails>0);await page.screenshot({path:path.join(output,'collector-trail.png')});await page.evaluate(()=>window.scene.setControls({reducedMotion:true,turbo:false}));}
    if(captureIntro){await page.waitForFunction(()=>window.cues.some(c=>c.name==='continue-required'));await page.screenshot({path:path.join(output,'bonus-intro.png')});await page.evaluate(()=>{window.autoContinue=true;window.scene.continue()});}
    assert.equal(await presenting,true);cases++;
  }
  const entryCues=await page.evaluate(()=>window.allCues.map(c=>c.name));for(const required of ['money-collection','bonus-intro','feature-onboarding','continue-required','round-complete'])assert.ok(entryCues.includes(required),required);
  const priorFeature={active:['multiCollect'],remaining:5,played:2,totalWinMinor:0,wagerMinor:100,capRemainingMinor:500000},featureBoard=initialBoard();featureBoard[0][0]={symbol:21};
  await page.evaluate(state=>{window.scene.showState(state);window.autoContinue=false;window.cues=[]},{...state,feature:priorFeature});
  const featurePresentation=page.evaluate(round=>window.scene.presentRound(round),resolveBoard({board:featureBoard,wagerMinor:100,feature:priorFeature},()=>0));
  await page.waitForFunction(()=>window.cues.some(c=>c.name==='continue-required'&&c.data.kind==='feature-intro'));
  const featureCue=await page.evaluate(()=>window.cues.find(c=>c.name==='feature-intro'));assert.deepEqual(featureCue.data.active,['giantReels']);assert.equal(featureCue.data.count,3);assert.equal(featureCue.data.added,true);assert.ok((await page.evaluate(()=>window.scene.diagnostics.nativeClips)).some(item=>item.id==='introSpine'&&item.clip==='idle'));assert.equal(await page.evaluate(()=>window.scene.presenting),true);
  await page.screenshot({path:path.join(output,'feature-intro.png')});await page.evaluate(()=>{window.autoContinue=true;window.scene.continue()});assert.equal(await featurePresentation,true);cases++;
  await page.evaluate(state=>{window.scene.showState(state);window.scene.setControls({reducedMotion:false,turbo:true});window.cues=[]},state);
  const largeBoard=Array.from({length:6},()=>Array.from({length:4},()=>({symbol:3})));
  const bigPresentation=page.evaluate(round=>window.scene.presentRound(round),resolveBoard({board:largeBoard,wagerMinor:100},()=>0));
  await page.waitForFunction(()=>window.cues.some(c=>c.name==='pre-big-win-start'));const activeFx=await page.evaluate(()=>window.scene.diagnostics.fx);assert.ok(activeFx.activeFlashes>0);assert.equal(activeFx.activeExtras,5);await page.waitForTimeout(150);await page.screenshot({path:path.join(output,'pre-big-win.png')});
  await page.waitForFunction(()=>window.cues.some(c=>c.name==='win-stage'&&c.data.kind==='JustForTheWin'));
  await page.waitForTimeout(650);await page.screenshot({path:path.join(output,'jackpot-win.png')});assert.equal(await bigPresentation,true);cases++;
  const bigCues=await page.evaluate(()=>window.cues);assert.equal(bigCues.filter(c=>c.name==='win-stage').length,4);assert.ok(bigCues.some(c=>c.name==='anticipation'));
  await page.evaluate(state=>{window.scene.showState(state);window.cues=[]},state);
  const cancelled=page.evaluate(round=>window.scene.presentRound(round),resolveBoard({board:largeBoard,wagerMinor:100},()=>0));await page.waitForFunction(()=>window.cues.some(c=>c.name==='pre-big-win-start'));await page.evaluate(state=>window.scene.showState(state),state);assert.equal(await cancelled,false);cases++;
  await page.evaluate(()=>window.scene.setControls({reducedMotion:true,turbo:false}));
  const feature={active:['giantReels','multiCollect','cashReel'],remaining:1,played:9,totalWinMinor:500,wagerMinor:100,capRemainingMinor:500000};
  await page.evaluate(state=>window.scene.showState(state),{...state,feature});assert.equal(await page.evaluate(()=>window.scene.diagnostics.rows),6);cases++;
  const giant=Array.from({length:6},(_,c)=>Array.from({length:6},(_,r)=>({symbol:3+(c*3+r)%10})));giant[0][0]={symbol:30,moneyMinor:500};giant[2]=Array.from({length:6},()=>({symbol:30,moneyMinor:100}));giant[5][0]={symbol:2};
  await page.evaluate(state=>window.scene.showState(state),{...state,board:giant,feature});await page.setViewportSize({width:390,height:844});await page.waitForTimeout(250);await page.screenshot({path:path.join(output,'portrait-giant.png')});
  await page.evaluate(()=>{window.autoContinue=false;window.cues=[]});const summary=page.evaluate(round=>window.scene.presentRound(round),resolveBoard({board:giant,wagerMinor:100,feature},()=>1));await page.waitForFunction(()=>window.cues.some(c=>c.name==='continue-required'&&c.data.kind==='bonus-summary'));assert.equal(await page.evaluate(()=>window.scene.diagnostics.summaryActive),true);await page.screenshot({path:path.join(output,'bonus-summary.png')});await page.evaluate(()=>{window.autoContinue=true;window.scene.continue()});assert.equal(await summary,true);cases++;
  await page.evaluate(state=>window.scene.showState(state),{...state,board:giant,feature:null});assert.equal(await page.evaluate(()=>window.scene.diagnostics.rows),4);cases++;
  const cueNames=await page.evaluate(()=>window.cues.map(c=>c.name));for(const required of ['money-collection','bonus-summary','continue-required','round-complete'])assert.ok(cueNames.includes(required),required);
  for(const rows of [4,6]){
    await page.setViewportSize(rows===4?{width:1280,height:720}:{width:390,height:844});
    const edgeBoard=Array.from({length:6},(_,c)=>Array.from({length:rows},(_,r)=>({symbol:3+(c*3+r)%10})));for(let c=0;c<6;c++){edgeBoard[c][0]={symbol:20+c%3};edgeBoard[c][rows-1]={symbol:20+(c+2)%3};}for(let r=0;r<rows;r++){edgeBoard[0][r]={symbol:20+r%3};edgeBoard[5][r]={symbol:20+(r+2)%3};}
    const edgeFeature=rows===6?{active:['giantReels'],remaining:3,played:1,totalWinMinor:0,wagerMinor:100,capRemainingMinor:500000}:null;
    await page.evaluate(state=>{window.scene.showState(state);window.scene.setControls({busy:false,turbo:false,reducedMotion:false});window.cues=[]},{...state,board:edgeBoard,feature:edgeFeature});
    const geometry=await page.evaluate(()=>window.scene.diagnostics),glass=geometry.geometry.glass;for(const token of geometry.tokenBounds){const b=token.bounds;assert.ok(b.x>=glass.x-.1&&b.y>=glass.y-.1&&b.x+b.width<=glass.x+glass.width+.1&&b.y+b.height<=glass.y+glass.height+.1,`Native token ${token.symbol} at ${token.column},${token.row} inside glass`);}await page.screenshot({path:path.join(output,`gem-edge-${rows}-idle.png`)});
    const result=resolveBoard({board:edgeBoard,wagerMinor:100,feature:edgeFeature},()=>1),presenting=page.evaluate(round=>window.scene.presentRound(round),result);
    await page.waitForFunction(()=>window.scene.diagnostics.reelMotion.columns[0].recycled>1&&window.scene.diagnostics.reelMotion.columns[0].moving);await page.screenshot({path:path.join(output,`gem-edge-${rows}-spinning.png`)});
    await page.waitForFunction(()=>window.cues.some(c=>c.name==='gem-flight'));await page.waitForTimeout(150);const flight=await page.evaluate(()=>window.scene.diagnostics);assert.equal(flight.gemFlights.aboveCabinet,true);assert.equal(flight.gemFlights.masked,false);assert.ok(['purpleParticle','redParticle','blueParticle'].every(id=>flight.particleTextures[id]>0));await page.screenshot({path:path.join(output,`gem-edge-${rows}-flight.png`)});await page.evaluate(()=>window.scene.setControls({reducedMotion:true}));assert.equal(await presenting,true);assert.deepEqual((await page.evaluate(()=>window.scene.diagnostics.renderedBoard)),result.board);assert.deepEqual(result.board,edgeBoard);cases++;
  }
  await page.evaluate(state=>window.scene.showState(state),state);const final=await page.evaluate(()=>window.scene.diagnostics);assert.equal(final.actors,baseline.actors);assert.equal(final.bindings,baseline.bindings);assert.equal(final.transients,0);assert.equal(final.particles,0);
  assert.equal(final.fx.activeTrails,0);assert.equal(final.fx.activeExtras,0);assert.equal(final.fx.activeFlashes,0);assert.ok(final.fx.createdTrails<=12);assert.ok(final.fx.createdFlashes<=36);
  await page.waitForTimeout(500);assert.equal(await page.evaluate(()=>window.allCues.filter(c=>c.name==='audio-error').length),0);
  }
  await page.evaluate(()=>window.scene.destroy());await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>window.scene.diagnostics.actors),0);await page.setViewportSize({width:1280,height:720});
  await page.evaluate(async()=>{
    const {FISH_SYMBOLS,loadNativeResources,Application,Text}=window.fixtureLibrary,native=await loadNativeResources(window.mediaManifest),app=new Application({width:1280,height:720,backgroundColor:0x142239,antialias:true,autoStart:false,resolution:1});document.querySelector('#game').appendChild(app.view);app.view.style.cssText='width:1280px;height:720px;display:block';
    const actors=FISH_SYMBOLS.map((fish,index)=>{const actor=native.spine('winAnimations',`sym_${fish.id}`);actor.position.set(128+index*256,235);app.stage.addChild(actor);const reference=native.sprite(`sym_${String(fish.id).padStart(2,'0')}`);reference.position.set(actor.x,520);app.stage.addChild(reference);const label=new Text(fish.name,{fontFamily:'Arial',fontSize:23,fill:0xffffff});label.anchor.set(.5);label.position.set(actor.x,35);app.stage.addChild(label);return {fish,actor};});
    const caption=new Text('',{fontFamily:'Arial',fontSize:22,fill:0xffffff});caption.anchor.set(.5);caption.position.set(640,680);app.stage.addChild(caption);window.fishGpu={native,app,actors,caption};
  });
  const fishPoses=[];
  for(const [clip,time]of [['idle',.25],['land',.1333],['dimmed',.2],['initial_win',.5],['cycle_win',.3333],['micro_win',.2]]){
    const observations=await page.evaluate(({clip,time})=>{
      const {native,app,actors,caption}=window.fishGpu;caption.text=`Native ${clip} at ${time}s — original animation above, replacement bitmap below`;
      for(const {actor}of actors){actor.state.clearTracks();actor.skeleton.setToSetupPose();const track=actor.state.setAnimation(0,clip,false);track.trackTime=time;actor.update(0);}app.renderer.render(app.stage);
      return actors.map(({fish,actor})=>{
        const bitmapId=`sym_${String(fish.id).padStart(2,'0')}`,expected=native.textures.get(bitmapId),bindings=[`sym_${fish.id}`,`sym_${fish.id}_add`].map(name=>{const slot=actor.skeleton.findSlot(name),index=actor.skeleton.slots.indexOf(slot),liveAttachment=slot.getAttachment(),attachment=liveAttachment??actor.skeleton.data.defaultSkin.getAttachment(index,`images/sym_${fish.id}`),sprite=slot.currentSprite??actor.slotContainers[index].children.find(child=>child.texture&&child.visible);return {slot:name,alpha:slot.color.a,active:!!liveAttachment,gpuVisible:!!liveAttachment&&slot.color.a>0&&!!sprite?.visible&&actor.slotContainers[index].visible,region:attachment.region.name,regionIsReplacement:attachment.region.texture===expected,renderedBaseIsReplacement:!!sprite&&sprite.texture.baseTexture===expected.baseTexture,rotation:sprite?.texture?.rotate??null,expectedUrl:window.mediaManifest.textures[bitmapId].url};});
        const pixels=app.renderer.extract.pixels(actor);let opaque=0,hash=2166136261;for(let i=0;i<pixels.length;i++){hash=Math.imul(hash^pixels[i],16777619)>>>0;if(i%4===3&&pixels[i]>32)opaque++;}return {id:fish.id,name:fish.name,clip,time,bindings,opaquePixels:opaque,pixelFingerprint:hash.toString(16)};
      });
    },{clip,time});
    for(const item of observations){assert.ok(item.opaquePixels>50);for(const binding of item.bindings){assert.equal(binding.regionIsReplacement,true,`${item.name}/${clip}/${binding.slot} atlas override`);if(binding.active){assert.equal(binding.renderedBaseIsReplacement,true,`${item.name}/${clip}/${binding.slot} GPU sprite`);assert.equal(binding.rotation,0);}assert.ok(binding.expectedUrl.endsWith(fishDefinitions.find(fish=>fish.id===item.id).file));}}
    if(clip==='initial_win'||clip==='cycle_win')assert.ok(observations.every(item=>item.bindings.find(binding=>binding.slot.endsWith('_add')).gpuVisible),'Native additive peak is actually rendered');
    fishPoses.push(...observations);await page.screenshot({path:path.join(output,`new-fish-${clip}.png`)});cases++;
  }
  await page.evaluate(()=>{const {app,actors,native}=window.fishGpu;for(const {actor}of actors)actor.destroy({children:true,texture:false,baseTexture:false});app.destroy(true,{children:true,texture:false,baseTexture:false});native.destroy();});
  const fishProofFile=path.join(output,'new-fish-gpu-proof.json');await writeFile(fishProofFile,JSON.stringify({fish:fishDefinitions,moving:fishMovingProof,poses:fishPoses},null,2));assert.deepEqual(errors,[]);await stopRecording?.();await page.close();console.log(JSON.stringify({presentationCases:cases,rebuilds:25,originalSpines:25,realWebAudio:true,brandedManifest:true,fishGpu:{fish:fishDefinitions.length,poses:6,verifiedBindings:fishPoses.reduce((sum,item)=>sum+item.bindings.length,0),movingModes:fishMovingProof.map(item=>item.mode),proof:fishProofFile},gemChain:{growthRounds:fishOnly?0:12,colors:3,...(recordVideo?{video:videoPath,fromSeconds:gemChainStart,toSeconds:gemChainEnd}:{})},lifecycle:{actors:baseline.actors,bindings:baseline.bindings,afterDestroy:0},errors,screenshots:output}));
}finally{await stopRecording?.();await browser.close();await new Promise(resolve=>server.close(resolve))}
