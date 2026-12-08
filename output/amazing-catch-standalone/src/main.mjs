import './styles.css';
import { AmazingCatchApi } from './api.mjs';
import { AudioBank } from './audio.mjs';
import { createScene } from './renderer.mjs';
import { MULTIPLIERS, REGULAR_SYMBOLS, WHEEL_PRIZES } from '../shared/contract.mjs';

const host = document.querySelector('#scene');
const hud = document.querySelector('#hud');
const loading = document.querySelector('#loading');
const panel = document.querySelector('#panel');
const announcement = document.querySelector('#announcement');
const api = new AmazingCatchApi();
const money = cents => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
const preference = (key, fallback) => { try { return localStorage.getItem(`amazing-catch:${key}`) ?? fallback; } catch { return fallback; } };
const savePreference = (key, value) => { try { localStorage.setItem(`amazing-catch:${key}`, String(value)); } catch { /* Preference storage is optional. */ } };
let scene, audio, media, session, busy = false, looping = false, unresolved = false;
let wager = Number(preference('bet', '100'));
let quick = preference('quick', 'false') === 'true';
let autoLeft = 0;
let lastWin = 0;
let exiting = false;

function text(id, value) { const element = document.getElementById(id); if (element) element.textContent = value; }
function announce(value) { announcement.textContent = value; }

function refreshHud() {
  if (!session) return;
  text('balance-value', money(session.balanceCents));
  text('bet-value', money(session.feature?.wagerCents ?? wager));
  text('win-value', money(lastWin));
  text('auto-value', autoLeft ? String(autoLeft) : 'AUTO');
  text('feature-value', session.feature
    ? `${session.feature.remaining} FREE SPINS · ${MULTIPLIERS[session.feature.level]}×` : '243 WAYS');
  document.getElementById('bet').disabled = busy || session.feature !== null || unresolved || autoLeft > 0;
  document.getElementById('autoplay').disabled = unresolved;
  document.getElementById('quick').setAttribute('aria-pressed', String(quick));
  document.getElementById('sound').setAttribute('aria-pressed', String(audio?.enabled));
  document.getElementById('sound').setAttribute('aria-label', audio?.enabled ? 'Mute sound' : 'Enable sound');
  for (const [buttonId, assetId] of [
    ['sound', audio?.enabled ? 'uiMenuBarIconSoundTexture' : 'uiMenuBarIconSoundToggledTexture'],
    ['quick', quick ? 'uiButtonIconQuickSpinToggledTexture' : 'uiButtonIconQuickSpinTexture'],
    ['autoplay', autoLeft ? 'uiButtonIconAutoPlayToggledTexture' : 'uiButtonIconAutoPlayTexture'],
  ]) {
    const image = document.getElementById(buttonId).querySelector('img');
    if (image && media.textures[assetId]) image.src = media.textures[assetId].url;
  }
  document.getElementById('spin-accessible').setAttribute('aria-label', busy ? 'Hurry presentation' : 'Spin');
  scene?.setUiState({ busy, quick, wagerCents: session.feature?.wagerCents ?? wager,
    canSpin: !unresolved && (session.feature !== null || session.balanceCents >= wager) });
  hud.classList.toggle('in-feature', session.feature !== null);
}

function icon(id, alt = '') {
  const resource = media.textures[id] || media.images[id];
  return resource ? `<img src="${resource.url}" alt="${alt}" draggable="false">` : '';
}

function mountHud() {
  hud.innerHTML = `
    <div class="feature-label" id="feature-value">243 WAYS</div>
    <div class="toolbar" aria-label="Game settings">
      <button id="menu" aria-label="Game menu">${icon('uiMenuBarIconOpenTexture')}<span class="icon-fallback">☰</span></button>
      <button id="sound" aria-label="Mute sound">${icon('uiMenuBarIconSoundTexture')}<span class="icon-fallback">♪</span></button>
      <button id="help" aria-label="Paytable and game rules">${icon('uiMenuBarIconPaytableTexture')}<span class="icon-fallback">i</span></button>
      <button id="fullscreen" aria-label="Toggle fullscreen"><span>⛶</span></button>
    </div>
    <div class="wallet-strip">
      <div class="wallet-item"><small>BALANCE</small><strong id="balance-value"></strong></div>
      <button id="bet" class="wallet-item"><small>BET <span>▾</span></small><strong id="bet-value"></strong></button>
      <div class="wallet-item win-item"><small>WIN</small><strong id="win-value">$0.00</strong></div>
    </div>
    <div class="spin-controls">
      <button id="quick" aria-label="Quick spin" aria-pressed="false">${icon('uiButtonIconQuickSpinTexture')}<span class="icon-fallback">ϟ</span></button>
      <button id="autoplay" aria-label="Autoplay">${icon('uiButtonIconAutoPlayTexture')}<span id="auto-value">AUTO</span></button>
    </div>
    <button id="spin-accessible" class="sr-only" aria-label="Spin"></button>
    <div id="status" class="status" role="status"></div>`;
  for (const element of hud.querySelectorAll('button')) {
    if (element.querySelector('img')) element.classList.add('has-native-icon');
    element.addEventListener('click', () => { void audio.unlock(); void audio.play('menuButton'); });
  }
  document.getElementById('menu').onclick = openMenu;
  document.getElementById('help').onclick = openHelp;
  document.getElementById('bet').onclick = openBets;
  document.getElementById('autoplay').onclick = openAutoplay;
  document.getElementById('quick').onclick = () => {
    quick = !quick; savePreference('quick', quick); refreshHud();
  };
  document.getElementById('sound').onclick = () => {
    audio.setEnabled(!audio.enabled); savePreference('sound', audio.enabled); refreshHud();
  };
  document.getElementById('fullscreen').onclick = () => {
    const promise = document.fullscreenElement ? document.exitFullscreen() : document.getElementById('game').requestFullscreen?.();
    promise?.catch(() => {});
  };
  document.getElementById('spin-accessible').onclick = spinIntent;
  hud.hidden = false;
}

function showPanel(title, content, bind) {
  if (panel.open) panel.close();
  panel.oncancel = null;
  panel.innerHTML = `<header><h1 id="panel-title">${title}</h1><button class="panel-close" aria-label="Close">×</button></header>${content}`;
  panel.querySelector('.panel-close').onclick = () => panel.close();
  panel.showModal();
  bind?.();
}

function openMenu() {
  showPanel('Amazing Catch', `<div class="menu-list"><button data-action="paytable">Paytable & rules</button>
    <button data-action="bets">Bet amount</button><button data-action="auto">Autoplay</button>
    <button data-action="sound">Sound: ${audio.enabled ? 'on' : 'off'}</button></div>`, () => {
    panel.querySelector('[data-action="paytable"]').onclick = openHelp;
    panel.querySelector('[data-action="bets"]').onclick = openBets;
    panel.querySelector('[data-action="auto"]').onclick = openAutoplay;
    panel.querySelector('[data-action="sound"]').onclick = () => {
      audio.setEnabled(!audio.enabled); savePreference('sound', audio.enabled); refreshHud(); openMenu();
    };
  });
}

function openBets() {
  if (busy || session.feature || unresolved || autoLeft > 0) return;
  showPanel('Choose your bet', `<div class="bet-grid">${session.bets.map(bet =>
    `<button data-bet="${bet}" class="${wager === bet ? 'selected' : ''}">${money(bet)}</button>`).join('')}</div>`, () => {
    for (const button of panel.querySelectorAll('[data-bet]')) button.onclick = () => {
      wager = Number(button.dataset.bet); savePreference('bet', wager); void audio.play('menuButton');
      panel.close(); refreshHud();
    };
  });
}

function openAutoplay() {
  if (autoLeft > 0) { autoLeft = 0; refreshHud(); return; }
  if (busy || unresolved) return;
  showPanel('Autoplay', '<p>Choose the number of paid spins. You can stop autoplay at any time. Awarded free spins finish using the original bet.</p>' +
    `<div class="bet-grid">${[10, 25, 50, 100].map(count => `<button data-auto="${count}">${count}</button>`).join('')}</div>`, () => {
    for (const button of panel.querySelectorAll('[data-auto]')) button.onclick = () => {
      autoLeft = Number(button.dataset.auto); panel.close(); void runLoop();
    };
  });
}

function openHelp() {
  const payouts = session.paytable || {};
  showPanel('Paytable & game rules', `<div class="rules"><p>Five reels, three rows, 243 ways. Matching symbols pay from the leftmost reel across three or more adjacent reels. The longest matching combination pays for each way.</p>
    <div class="paytable">${REGULAR_SYMBOLS.map(id => `<article>${icon(`sym_${String(id).padStart(2, '0')}`)}<div>${[5, 4, 3].map(count =>
      `<span><b>${count}</b> ${payouts[id]?.[count] ?? '—'}×</span>`).join('')}</div></article>`).join('')}</div>
    <h2>Money fish</h2><p>Money fish carry values from 0.5× to 100× your bet. Fish connecting from the first reel across at least three reels award their values added together. A fish is paid once even when it belongs to several winning ways.</p>
    <h2>Fishing Super Wheel</h2><p>Bonus tokens can trigger a wheel spin. The wheel awards ${Object.entries(WHEEL_PRIZES).map(([name, value]) => `${name} ${value}×`).join(', ')}. The collection display is decorative. The wheel does not trigger during free spins or on a spin that awards them.</p>
    <h2>Free spins</h2><p>Free Spins symbols on reels 1, 3 and 5 award 10 free spins. Collect symbols on reel 5 collect all visible money fish. Golden Lures can appear on reels 1, 3 and 5.</p>
    <p>Four Golden Lures unlock each next multiplier: 1×, 2×, 3×, 5× and 25×. Finish the current stage to activate an unlocked level and receive five more spins. The active multiplier applies to way wins and collected fish.</p>
    <p>A complete paid round, including all its features, is capped at 5,000× its original bet. Reaching that limit completes the feature.</p>
    <h2>Controls</h2><p>Press Spin or Space to start. Press again to hurry the presentation. Quick spin changes animation speed. None of these controls changes a server result. Interrupted rounds recover with the original operation and wager.</p></div>`);
}

function spinIntent() {
  void audio?.unlock();
  if (panel.open || unresolved) return;
  if (busy) { autoLeft = 0; scene?.hurry?.(); refreshHud(); return; }
  void runLoop();
}

function showError(error, initial = false) {
  autoLeft = 0;
  try { unresolved = api.session !== null && api.pending() !== null; }
  catch { unresolved = true; }
  const message = document.createElement('p');
  message.textContent = error.message || 'The game could not be opened.';
  showPanel(unresolved ? 'Recover your round' : 'Game message', `<div class="error-content"></div><button class="primary" id="recover">${unresolved ? 'Recover round' : initial ? 'Reload game' : 'Continue'}</button>`, () => {
    panel.querySelector('.error-content').append(message);
    document.getElementById('recover').onclick = async () => {
      if (initial && !session) { location.reload(); return; }
      panel.close();
      if (unresolved) void runLoop(true);
      else {
        try {
          session = (await api.initialize()).session;
          scene?.setSession(session); refreshHud();
          if (session.feature) void runLoop();
        } catch (nextError) { showError(nextError); }
      }
    };
    if (unresolved) panel.querySelector('.panel-close').hidden = true;
  });
  if (unresolved) panel.oncancel = event => event.preventDefault();
  else panel.oncancel = null;
  announce(message.textContent);
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function runLoop(recover = false) {
  if (looping || exiting) return;
  looping = true;
  let first = true;
  try {
    while (first || session.feature || autoLeft > 0) {
      if (exiting) break;
      if (panel.open) break;
      first = false;
      const activeBet = session.feature?.wagerCents ?? wager;
      if (!recover && !session.feature && session.balanceCents < activeBet) {
        autoLeft = 0; throw new Error('Your balance is below the selected bet. Choose a lower bet to continue.');
      }
      busy = true; unresolved = false; refreshHud();
      scene.startSpin({ quick, freeSpin: session.feature !== null });
      const round = recover ? await api.recover() : await api.spin(activeBet);
      recover = false;
      if (round.debitCents > 0 && autoLeft > 0) autoLeft--;
      await scene.settle(round);
      if (exiting) break;
      session = round; lastWin = round.winCents;
      if (round.featureEvents.completed) text('status', `FREE SPINS TOTAL ${money(round.featureEvents.totalWinCents)}`);
      else text('status', '');
      announce(round.winCents ? `Win ${money(round.winCents)}. Balance ${money(round.balanceCents)}.` : `Balance ${money(round.balanceCents)}.`);
      busy = false; refreshHud();
      if (session.feature || autoLeft > 0) await wait(quick ? 180 : 450);
      else break;
    }
  } catch (error) {
    if (exiting) return;
    busy = false;
    scene?.setSession(session ?? api.session);
    showError(error);
  } finally { looping = false; busy = false; if (!exiting) refreshHud(); }
}

async function boot() {
  try {
    const response = await fetch('/media/manifest.json');
    if (!response.ok) throw new Error('The local game media are missing.');
    media = await response.json();
    audio = new AudioBank(media.sounds);
    audio.setEnabled(preference('sound', 'true') === 'true');
    scene = await createScene(host, { mediaManifest: media,
      onSpin: spinIntent, onQuickStop: spinIntent,
      onPresentation: phase => hud.classList.toggle('presentation-wheel', phase === 'wheel'),
      onProgress: value => { loading.querySelector('progress').value = typeof value === 'number' ? value : value.loaded / value.total; },
      onCue: (name, options = {}) => {
        if (options.ambience) void audio.ambience(options.ambience, options.level);
        else if (options.stop) audio.stop(name, options.fade);
        else void audio.play(name, options);
      },
    });
    const initial = await api.initialize();
    session = initial.session;
    if (!session.bets.includes(wager)) wager = session.bets.includes(100) ? 100 : session.bets[0];
    lastWin = initial.recoveredRound?.winCents ?? session.lastWinCents ?? 0;
    scene.setSession(session);
    mountHud(); refreshHud(); loading.hidden = true;
    if (initial.recoveredRound) announce(`Your interrupted round recovered. Win ${money(lastWin)}.`);
    if (session.feature) setTimeout(() => { if (!panel.open) void runLoop(); }, 700);
  } catch (error) {
    if (api.session && scene && !session) {
      session = api.session;
      scene.setSession(session);
      mountHud(); refreshHud(); loading.hidden = true;
    }
    loading.querySelector('small').textContent = 'The game could not be opened.';
    showError(error, true);
  }
}

document.addEventListener('keydown', event => {
  if (event.code !== 'Space' || event.repeat || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
  if (panel.open) return;
  event.preventDefault(); spinIntent();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { autoLeft = 0; refreshHud(); }
});
window.addEventListener('pagehide', () => { exiting = true; scene?.destroy(); audio?.destroy(); });
void boot();
