import { Application, Assets, Graphics } from 'pixi.js';
import { createIslandBackground, ISLAND_ENVIRONMENT, withGameEnvironment } from '../../../client/src/environment.mjs';
import { createCabinet, cabinetGeometry, withGameCabinet, GAME_CABINET, CABINET_ASSEMBLY } from '../../../client/src/cabinet.mjs';
import { computeLayout } from '../../../client/src/scene-math.mjs';
import { withOriginalArtwork } from '../../../client/src/original-art.mjs';
import { NUMBER_ATLAS_ID } from '../../../client/src/typography.mjs';

// Isolated artwork review: no controller, game scene, API or wager requests.
const root = document.querySelector('#art-stage');
const loading = document.querySelector('#loading');
const cabinetToggle = document.querySelector('#cabinet-toggle');
const dimToggle = document.querySelector('#dim-toggle');
const openingMode = document.querySelector('#opening-mode');
const orientationMode = document.querySelector('#orientation-mode');
const playToggle = document.querySelector('#play-toggle');
const scrub = document.querySelector('#frame-scrub');
const readout = document.querySelector('#frame-readout');
const caption = document.querySelector('#view-caption');
const frameCount = 160, sampleRate = frameCount / ISLAND_ENVIRONMENT.cycleSeconds;
let playing = true, currentFrame = 0, frameRemainder = 0;

async function start() {
  const manifest = withOriginalArtwork(withGameCabinet(withGameEnvironment({}, '/original', document.baseURI), '/original', document.baseURI), '/original', document.baseURI);
  const ids=[ISLAND_ENVIRONMENT.landscape.id,ISLAND_ENVIRONMENT.portrait.id,GAME_CABINET.id,CABINET_ASSEMBLY.crank.textureId,NUMBER_ATLAS_ID];
  const textures = new Map(await Promise.all(ids
    .map(async id => [id, await Assets.load(manifest.textures[id].url)])));
  const app = new Application({ width: 1600, height: 900, backgroundAlpha: 0, antialias: true,
    resolution: Math.min(2, devicePixelRatio || 1), autoDensity: true });
  root.appendChild(app.view); loading.remove();
  const environment = createIslandBackground({ textures });
  const cabinet = createCabinet({ textures,previewAmount:'1.00' }); app.stage.addChild(environment.display, cabinet.display);
  const glass = new Graphics(); cabinet.display.addChildAt(glass, 0);
  function layoutCabinet() {
    const portrait = orientationMode.value === 'portrait';
    const width = portrait ? 900 : 1600, height = portrait ? 1500 : 900;
    app.renderer.resize(width, height); root.style.aspectRatio = `${width} / ${height}`;
    environment.resize(width, height);
    const expanded = openingMode.value === 'expanded';
    const gameLayout = computeLayout(width, height, expanded ? 1 : 0);
    cabinet.setExpansion(gameLayout.expansion);
    const opening = cabinetGeometry(gameLayout.expansion).opening;
    const fit = gameLayout.scale * gameLayout.reel.scale;
    const centerX = gameLayout.cx + gameLayout.reel.x * gameLayout.scale;
    const centerY = gameLayout.cy + gameLayout.reel.y * gameLayout.scale;
    cabinet.display.scale.set(fit);
    cabinet.display.position.set(centerX, centerY);
    cabinet.fitControlsToViewport(width,height);
    const count = expanded ? 6 : 4;
    glass.clear().beginFill(0x102f2d, .97).drawRect(opening.x, opening.y, opening.width, opening.height).endFill();
    glass.lineStyle(1.2, 0xb0d7c4, .12);
    for (let i = 1; i < 6; i++) glass.moveTo(opening.x + opening.width * i / 6, opening.y).lineTo(opening.x + opening.width * i / 6, opening.y + opening.height);
    for (let i = 1; i < count; i++) glass.moveTo(opening.x, opening.y + opening.height * i / count).lineTo(opening.x + opening.width, opening.y + opening.height * i / count);
    cabinet.display.visible = cabinetToggle.checked;
    environment.setDim(dimToggle.checked && cabinet.display.visible ? .2 : 0);
    caption.textContent = cabinet.display.visible ? expanded ? 'Expanded opening · 6 × 6 clearance study' : 'Installed cabinet · blank 6 × 4 opening · current game scale' : 'Island environment · beach wash + subtle palm sway';
  }
  function drawFrame(frame) {
    environment.setTime(frame / sampleRate);
    scrub.value = String(frame);
    readout.value = `${String(frame + 1).padStart(3, '0')} / 160 · ${(frame / sampleRate).toFixed(2)}s`;
  }
  function setPlaying(value) {
    playing = value; frameRemainder = 0;
    playToggle.textContent = playing ? 'Pause' : 'Play';
    playToggle.setAttribute('aria-pressed', String(!playing));
  }
  playToggle.addEventListener('click', () => setPlaying(!playing));
  scrub.addEventListener('input', () => { setPlaying(false); currentFrame = Number(scrub.value); drawFrame(currentFrame); });
  cabinetToggle.addEventListener('change', layoutCabinet);
  document.querySelector('#background-only').addEventListener('click', () => { cabinetToggle.checked = false; layoutCabinet(); });
  openingMode.addEventListener('change', layoutCabinet);
  orientationMode.addEventListener('change', layoutCabinet);
  let crankElapsedMs=null;
  const crankToggle=document.querySelector('#crank-toggle');
  crankToggle.removeAttribute('aria-pressed');
  crankToggle.textContent='Wind crank';
  crankToggle.addEventListener('click',()=>{
    if(crankToggle.disabled)return;
    cabinet.setControls({busy:false});
    cabinet.setControls({busy:true});
    crankElapsedMs=0;
    crankToggle.disabled=true;
    crankToggle.textContent='Winding…';
  });
  dimToggle.addEventListener('change', () => environment.setDim(dimToggle.checked && cabinet.display.visible ? .2 : 0));
  app.ticker.add(() => {
    const deltaMs=Math.min(app.ticker.deltaMS,100);
    cabinet.update(deltaMs,matchMedia('(prefers-reduced-motion: reduce)').matches);
    if(crankElapsedMs!==null){
      crankElapsedMs+=deltaMs;
      if(crankElapsedMs>=CABINET_ASSEMBLY.crank.turnMs){
        cabinet.setControls({busy:false});
        crankElapsedMs=null;
        crankToggle.disabled=false;
        crankToggle.textContent='Wind crank';
      }
    }
    if (!playing) return;
    frameRemainder += Math.min(app.ticker.deltaMS, 100) * sampleRate / 1000;
    if (frameRemainder < 1) return;
    const steps = Math.floor(frameRemainder); frameRemainder -= steps;
    currentFrame = (currentFrame + steps) % frameCount; drawFrame(currentFrame);
  });
  layoutCabinet(); drawFrame(0);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(false);
  window.addEventListener('pagehide', () => { environment.destroy(); cabinet.destroy(); app.destroy(true, { children: true, texture: true, baseTexture: true }); }, { once: true });
}
start().catch(error => {
  loading.textContent = `Artwork preview could not load: ${error.message}`;
  console.error(error);
});
