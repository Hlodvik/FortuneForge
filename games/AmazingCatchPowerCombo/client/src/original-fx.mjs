import { CATCH_FEATURES as FEATURES } from './language.mjs';

const SOURCE = 'client/src/original-fx.mjs';
const INK = '#092b30', TEAL = '#0d666a', GOLD = '#f7d58b', AQUA = '#a7f4ee';
const regions = new Map(), bitmaps = new Map();
function region(spineId, names, role, extra = {}) {
  for (const name of Array.isArray(names) ? names : [names]) regions.set(`${spineId}/${name}`, { role, ...extra });
}
function sequence(spineId, prefix, count, role) {
  for (let index = 0; index < count; index++) region(spineId, `${prefix}${String(index).padStart(3, '0')}`, role, { index, count });
}
function bitmap(ids, role, extra = {}) { for (const id of ids) bitmaps.set(id, { role, ...extra }); }

region('reelAreaBG', 'images/reel bg reflections', 'reflection');
region('reelAreaBG', 'images/reel_bg_mg', 'reel-background');
sequence('winbox', 'images/blue/blue_', 15, 'win-stroke');
sequence('winbox', 'images/orange/orange_', 15, 'win-stroke');
region('spineModals', 'bg', 'panel');
region('spineModals', '5000x', 'text', { text: '5,000×\nMAX WIN' });
region('spineModals', 'collect_to_win', 'text', { text: 'GROW YOUR\nCATCH' });
for (const [name, material] of [['giant_reels', 'gold'], ['multi_collect', 'platinum'], ['cash_reel', 'diamond']]) region('spineModals', name, 'feature-card', { material });
for (const [prefix, count] of [['01_BigWin_sweep/BigWin_sweep_', 15], ['02_MegaWin_sweep/02_MegaWin_sweep_', 15], ['03_EpicWin_sweep/03_EpicWin_sweep_', 15], ['04_JFTW_sweep/04_JFTW_sweep_', 15]]) sequence('bigWinSequence', prefix, count, 'spark');
for (const [name, text] of [['big win', 'BIG CATCH'], ['mega win', 'HUGE CATCH'], ['epic win', 'GIANT CATCH'], ['jftw', 'REEL\nRICHES']]) region('bigWinSequence', name, 'text', { text });
region('bigWinSequence', ['circle', 'flare'], 'glow');
region('bigWinSequence', ['rays', 'sun_rays'], 'rays');
region('bigWinSequence', 'particles_explosion_013', 'splash', { index: 5, count: 11 });
sequence('bigWinSequence', 'particles_side/particles_side_', 30, 'splash');
region('introSpine', 'images/fs intro plate', 'panel');
region('introSpine', 'images/shield_glow', 'glow');
region('introSpine', 'images/star', 'spark'); sequence('introSpine', 'images/stroke/stroke_', 10, 'win-stroke');
region('goldenReelOnboarding', 'images/fs_reel_bg_dark', 'reel-background');
region('goldenReelOnboarding', 'images/gradient', 'reflection');
region('goldenReelOnboarding', 'images/sym_30', 'fish', { material: 'diamond' });
region('goldenReelOnboarding', 'images/win_box', 'win-stroke');
sequence('multipleCollectOnboarding', 'images/Water_splash/Water_splash_', 11, 'splash');
region('multipleCollectOnboarding', 'images/glow_box', 'glow');
region('multipleCollectOnboarding', 'images/reel_area_fader', 'fader');
region('multipleCollectOnboarding', 'images/sym_2', 'art', { art: 'originalFishingRod' });
region('fsReTriggerPopup', 'images/+3 fs', 'text', { text: '+3\nEXTRA SPINS' });
region('fsReTriggerPopup', 'images/+3 fs bg_1', 'panel');
region('fsReTriggerPopup', 'images/circle', 'glow');
region('fsReTriggerPopup', 'images/fs_reel_bg_dark', 'reel-background');
region('fsReTriggerPopup', 'images/rays', 'rays');
region('reelExcitementBack', 'images/glow_box', 'glow');
region('reelExcitementFront', 'images/glow_box', 'glow');
sequence('reelExcitementFront', 'images/glow_frame/glow_frame_', 12, 'win-stroke');
for (const [name, material] of [['giant_reels', 'gold'], ['multi_collect', 'platinum'], ['golden_reel', 'diamond']]) region('freeSpinWinPopup', `image/${name}`, 'feature-title', { material });

bitmap(['coins'], 'fish-sheet'); bitmap(['gem_particles'], 'bubble-sheet');
bitmap(['mediumWinParticle', 'largeWinParticle', 'moneyCollectParticle'], 'droplet');
bitmap(['blueParticle', 'redParticle', 'purpleParticle', 'countupGlow', 'preBigWin', 'sideGlow'], 'glow');
bitmap(['winHighlightBox'], 'win-stroke'); bitmap(['spinTrail'], 'spin-trail');
bitmap(['tile', 'freespinTile'], 'reel-background');
for (const [id, material] of [['introGiantReels', 'gold'], ['introMultiCollect', 'platinum'], ['introCashReel', 'diamond'], ['introGiantReelsStacked', 'gold'], ['introMultiCollectStacked', 'platinum'], ['introCashReelStacked', 'diamond'], ['giantReel', 'gold'], ['multiCollect', 'platinum'], ['cashReel', 'diamond']]) bitmap([id], 'feature-card', { material });
bitmap(['paytebleWays'], 'ways-card'); bitmap(['freeGamesLogo', 'free_games_logo'], 'text', { text: 'REEL RICHES\nFREE SPINS' });

function description(config) {
  return { origin: 'original-code-art', role: config.role, source: SOURCE,
    style: 'island-teal-brass-v1', retained: 'native timing/mesh/UV layout' };
}
function required(map, key) {
  const config = map.get(key);
  if (!config) throw new Error(`No original FX artwork is defined for ${key}`);
  return config;
}
export const ORIGINAL_FX_REGISTRY = Object.freeze({
  regions: Object.freeze([...regions.keys()]), bitmaps: Object.freeze([...bitmaps.keys()]),
});
export const describeOriginalRegion = (spineId, regionName) => description(required(regions, `${spineId}/${regionName}`));
export const describeOriginalBitmap = id => description(required(bitmaps, id));

function rounded(ctx, x, y, w, h, radius) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.max(0, Math.min(radius, w / 2, h / 2)));
}
function panel(ctx, w, h) {
  const border = Math.max(2, Math.min(w, h) * .035), inset = border / 2;
  const fill = ctx.createLinearGradient(0, 0, 0, h);
  fill.addColorStop(0, '#20656b'); fill.addColorStop(.42, '#103e43'); fill.addColorStop(1, '#082c31');
  rounded(ctx, inset, inset, w - border, h - border, Math.min(w, h) * .12);
  ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = border; ctx.strokeStyle = GOLD; ctx.stroke();
  rounded(ctx, border * 1.7, border * 1.7, w - border * 3.4, h - border * 3.4, Math.min(w, h) * .08);
  ctx.lineWidth = Math.max(1, border * .22); ctx.strokeStyle = '#73b3ac'; ctx.stroke();
}
function lettering(ctx, text, w, h, drawNumber) {
  const lines = text.split('\n'), rowHeight = h / lines.length;
  const fill = ctx.createLinearGradient(0, 0, 0, h);
  fill.addColorStop(0, '#fffde7'); fill.addColorStop(.34, '#e9d5aa');
  fill.addColorStop(.56, '#fff9df'); fill.addColorStop(1, '#d4b273');
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (let row = 0; row < lines.length; row++) {
    if (/^[0-9.,×+−-]+$/.test(lines[row])) {
      if (typeof drawNumber !== 'function') throw new Error('Original numeric artwork callback is required for numeric FX labels');
      drawNumber(lines[row], 0, rowHeight * (row + .10), w, rowHeight * .80);
      continue;
    }
    let size = rowHeight * .76;
    ctx.font = `italic 900 ${size}px Georgia, "Times New Roman", serif`;
    size *= Math.min(1, w * .89 / Math.max(1, ctx.measureText(lines[row]).width));
    ctx.font = `italic 900 ${size}px Georgia, "Times New Roman", serif`;
    const y = rowHeight * (row + .51);
    const depth = Math.max(1, size * .065);
    ctx.lineWidth = Math.max(1, size * .13); ctx.strokeStyle = INK;
    ctx.strokeText(lines[row], w / 2 + depth * .35, y + depth);
    ctx.fillStyle = '#0c454b'; ctx.fillText(lines[row], w / 2 + depth * .35, y + depth);
    ctx.lineWidth = Math.max(1, size * .085); ctx.strokeStyle = '#bf964c';
    ctx.strokeText(lines[row], w / 2, y); ctx.fillStyle = fill; ctx.fillText(lines[row], w / 2, y);
  }
}
function glow(ctx, w, h) {
  ctx.save(); ctx.translate(w / 2, h / 2); ctx.scale(w / 2, h / 2);
  const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  fill.addColorStop(0, '#fff8d5e6'); fill.addColorStop(.22, '#bafbf5b0');
  fill.addColorStop(.55, '#5edbce50'); fill.addColorStop(1, '#31aca000');
  ctx.fillStyle = fill; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
}
function spark(ctx, w, h, index = 3, count = 15) {
  const strength = .6 + .4 * Math.sin((index + 1) / count * Math.PI);
  ctx.save(); ctx.translate(w / 2, h / 2); ctx.scale(strength, strength);
  const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(w, h) / 2);
  fill.addColorStop(0, '#ffffffff'); fill.addColorStop(.2, '#fff2b9dc'); fill.addColorStop(1, '#fff2b900');
  ctx.fillStyle = fill; ctx.beginPath();
  ctx.moveTo(0, -h * .49); ctx.quadraticCurveTo(w * .06, -h * .08, w * .49, 0);
  ctx.quadraticCurveTo(w * .06, h * .08, 0, h * .49);
  ctx.quadraticCurveTo(-w * .06, h * .08, -w * .49, 0);
  ctx.quadraticCurveTo(-w * .06, -h * .08, 0, -h * .49); ctx.fill(); ctx.restore();
}
function splash(ctx, w, h, index = 4, count = 11) {
  const p = (index + 1) / Math.max(2, count), spread = .22 + .70 * p;
  const fill = ctx.createLinearGradient(0, 0, 0, h);
  fill.addColorStop(0, '#efffffd9'); fill.addColorStop(.58, '#89f2edbd'); fill.addColorStop(1, '#2eaaa02b');
  ctx.fillStyle = fill; ctx.strokeStyle = '#e9fff2db'; ctx.lineWidth = Math.max(1, Math.min(w, h) * .018);
  ctx.beginPath(); ctx.moveTo(w * (.5 - spread / 2), h * .9);
  for (let i = 0; i <= 8; i++) {
    const x = .5 - spread / 2 + spread * i / 8;
    const peak = .82 - Math.sin(i / 8 * Math.PI) * (.38 + .18 * Math.sin(p * Math.PI));
    ctx.quadraticCurveTo(w * (x + spread / 20), h * peak, w * (x + spread / 16), h * .83);
  }
  ctx.lineTo(w * (.5 + spread / 2), h * .98); ctx.closePath(); ctx.fill(); ctx.stroke();
  for (let i = 0; i < 6; i++) {
    const angle = Math.PI * (1.12 + i * .15), r = .20 + p * .25;
    const x = w * (.5 + Math.cos(angle) * r), y = h * (.77 + Math.sin(angle) * r);
    ctx.beginPath(); ctx.ellipse(x, y, w * (.015 + (i % 3) * .004), h * .04, -.7 + i * .24, 0, Math.PI * 2); ctx.fill();
  }
}
function winStroke(ctx, w, h, index = 0, count = 15) {
  const inset = Math.max(2, Math.min(w, h) * .08);
  ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2, Math.min(w, h) * .055);
  const color = ctx.createLinearGradient(0, 0, w, h);
  color.addColorStop(0, '#fff5cf'); color.addColorStop(.5, '#f3c76c'); color.addColorStop(1, '#89f3e2');
  ctx.strokeStyle = color; rounded(ctx, inset, inset, w - inset * 2, h - inset * 2, Math.min(w, h) * .14); ctx.stroke();
  ctx.save(); ctx.translate(w * (.18 + .64 * index / Math.max(1, count - 1)), h * .10);
  spark(ctx, w * .25, h * .25); ctx.restore();
}
function drawArt(drawArtwork, id, x, y, w, h) {
  if (typeof drawArtwork !== 'function') throw new Error(`New original artwork callback is required for ${id}`);
  drawArtwork(id, x, y, w, h);
}
function featureCard(ctx, material, w, h, drawArtwork, titleOnly = false) {
  const feature = FEATURES[material];
  if (!feature) throw new Error(`Unknown original feature material ${material}`);
  if (titleOnly) { lettering(ctx, feature.title, w, h); return; }
  panel(ctx, w, h);
  const tall = h > w * .60;
  drawArt(drawArtwork, feature.art, w * .04, h * (tall ? .12 : .16), w * (tall ? .92 : .27), h * (tall ? .48 : .68));
  ctx.save(); ctx.translate(w * (tall ? .07 : .32), h * (tall ? .62 : .10));
  lettering(ctx, `${feature.title}\n${feature.detail}`, w * (tall ? .86 : .63), h * (tall ? .28 : .80)); ctx.restore();
}
function render(ctx, config, w, h, drawArtwork, drawNumber) {
  switch (config.role) {
    case 'text': lettering(ctx, config.text, w, h, drawNumber); break;
    case 'panel': panel(ctx, w, h); break;
    case 'fader': ctx.fillStyle = '#06282dea'; ctx.fillRect(0, 0, w, h); break;
    case 'reel-background': {
      const fill = ctx.createLinearGradient(0, 0, w, 0);
      fill.addColorStop(0, '#092d36'); fill.addColorStop(.5, '#123e47'); fill.addColorStop(1, '#082b35');
      ctx.fillStyle = fill; ctx.fillRect(0, 0, w, h); break;
    }
    case 'reflection': {
      const fill = ctx.createLinearGradient(0, 0, w, h);
      fill.addColorStop(0, '#dbfff500'); fill.addColorStop(.5, '#dbfff54a'); fill.addColorStop(1, '#dbfff500');
      ctx.fillStyle = fill; ctx.fillRect(0, 0, w, h); break;
    }
    case 'glow': glow(ctx, w, h); break;
    case 'spark': spark(ctx, w, h, config.index, config.count); break;
    case 'splash': splash(ctx, w, h, config.index, config.count); break;
    case 'win-stroke': winStroke(ctx, w, h, config.index, config.count); break;
    case 'rays':
      glow(ctx, w, h); ctx.save(); ctx.translate(w / 2, h / 2);
      for (let i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.fillStyle = i % 2 ? '#fff4ce24' : '#9ff7e520'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-w * .065, -h * .49); ctx.lineTo(w * .065, -h * .49); ctx.closePath(); ctx.fill(); }
      ctx.restore(); break;
    case 'fish': drawArt(drawArtwork, FEATURES[config.material].art, 0, 0, w, h); break;
    case 'art': drawArt(drawArtwork, config.art, 0, 0, w, h); break;
    case 'feature-title': featureCard(ctx, config.material, w, h, drawArtwork, true); break;
    case 'feature-card': featureCard(ctx, config.material, w, h, drawArtwork); break;
    case 'ways-card':
      panel(ctx, w, h);
      for (let i = 0; i < 6; i++) for (let row = 0; row < 4; row++) {
        const cw = w * .06, ch = h * .125, x = w * .05 + i * cw, y = h * .25 + row * ch;
        ctx.strokeStyle = AQUA; ctx.lineWidth = Math.max(1, h * .006); rounded(ctx, x, y, cw * .85, ch * .85, ch * .12); ctx.stroke();
      }
      if (typeof drawNumber !== 'function') throw new Error('Original numeric artwork callback is required for the ways guide');
      drawNumber('4096', w * .44, h * .12, w * .51, h * .40);
      ctx.save(); ctx.translate(w * .44, h * .54); lettering(ctx, 'WAYS', w * .51, h * .26); ctx.restore(); break;
    case 'fish-sheet': case 'bubble-sheet': {
      const cw = w / 4, ch = h / 4, arts = ['originalGoldFish', 'originalPlatinumFish', 'originalDiamondFish'];
      for (let i = 0; i < 16; i++) {
        const x = i % 4 * cw, y = Math.floor(i / 4) * ch;
        if (config.role === 'fish-sheet') {
          const turn = .2 + .8 * Math.abs(Math.cos(i / 16 * Math.PI * 2));
          drawArt(drawArtwork, arts[i % arts.length], x + cw * (.5 - turn * .44), y + ch * .08, cw * turn * .88, ch * .84);
        } else {
          ctx.save(); ctx.translate(x, y); glow(ctx, cw, ch);
          ctx.strokeStyle = '#d7fff3b3'; ctx.lineWidth = Math.max(1, cw * .025); ctx.beginPath(); ctx.ellipse(cw * .5, ch * .5, cw * .24, ch * .24, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        }
      }
      break;
    }
    case 'droplet':
      glow(ctx, w, h); ctx.fillStyle = '#c9fff2cc'; ctx.beginPath(); ctx.moveTo(w * .5, h * .08);
      ctx.bezierCurveTo(w * .62, h * .34, w * .95, h * .72, w * .5, h * .91);
      ctx.bezierCurveTo(w * .05, h * .72, w * .38, h * .34, w * .5, h * .08); ctx.fill(); break;
    case 'spin-trail': {
      const fill = ctx.createLinearGradient(0, 0, 0, h);
      fill.addColorStop(0, '#6ff4de00'); fill.addColorStop(.48, '#b7fff54d'); fill.addColorStop(1, '#6ff4de00');
      ctx.fillStyle = fill; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 7; i++) { ctx.fillStyle = i % 2 ? '#f5df9b30' : '#d3fff82b'; ctx.fillRect(w * (.12 + i * .12), h * .03, w * .025, h * .94); }
      break;
    }
    default: throw new Error(`Original artwork role ${config.role} has no painter`);
  }
}
function paint(ctx, config, width, height, drawArtwork, drawNumber) {
  if (!ctx || !(width > 0) || !(height > 0)) throw new TypeError('Original artwork requires a drawing context and positive dimensions');
  ctx.save(); ctx.clearRect(0, 0, width, height); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  try { render(ctx, config, width, height, drawArtwork, drawNumber); } finally { ctx.restore(); }
}
export function drawOriginalRegion(ctx, { spineId, regionName, width, height, drawArtwork, drawNumber }) {
  paint(ctx, required(regions, `${spineId}/${regionName}`), width, height, drawArtwork, drawNumber);
}
export function drawOriginalBitmap(ctx, { id, width, height, drawArtwork, drawNumber }) {
  paint(ctx, required(bitmaps, id), width, height, drawArtwork, drawNumber);
}
