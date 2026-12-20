import { createGameApi } from './api.mjs';
import { createController } from './controller.mjs';
import { createControls } from './controls.mjs';
import { createScene } from './scene.mjs';
import { GAME_ID } from '../../shared/contract.mjs';
import { GAME_DISPLAY_NAME, withGameBranding } from './branding.mjs';
import { withGameMusic } from './music.mjs';
import { withGameEnvironment } from './environment.mjs';
import { withGameCabinet } from './cabinet.mjs';
import { withOriginalArtwork } from './original-art.mjs';
import { withOriginalSounds } from './original-sounds.mjs';
import { ENGLISH } from './language.mjs';
import './styles.css';

function originalUrls(manifest, assetBase) {
  const base = new URL(`${assetBase.replace(/\/$/, '')}/`, document.baseURI);
  function visit(value) {
    if (Array.isArray(value)) return value.map(visit);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
      typeof item === 'string' && ['url', 'json', 'atlas'].includes(key) && item.startsWith('/original/')
        ? new URL(item.slice('/original/'.length), base).href : visit(item),
    ]));
  }
  return visit(manifest);
}

async function loadInterfaceFonts(manifest) {
  const faces = (manifest.fonts?.Roboto ?? []).map(descriptor => {
    const face = new FontFace(descriptor.family, `url("${descriptor.url}")`, {
      weight: String(descriptor.weight), style: descriptor.style,
      ...(descriptor.unicodeRange ? { unicodeRange: descriptor.unicodeRange } : {}),
    });
    document.fonts.add(face);
    return { face, descriptor };
  });
  await Promise.all(faces.filter(({ descriptor }) => /U\+0000-00FF/i.test(descriptor.unicodeRange ?? ''))
    .map(({ face }) => face.load()));
  return () => { for (const { face } of faces) document.fonts.delete(face); };
}

/** Actual package-owned entry. The host supplies authenticated transport and a mount point. */
export async function mountPowerCombo({ element, transport, assetBase = '/original',
  apiBase = '/api', storage = globalThis.localStorage, onPresentation = () => {} } = {}) {
  if (!element || typeof transport !== 'function') throw new TypeError('A mount point and authenticated transport are required.');
  const abort = new AbortController();
  element.classList.add('acpc-root');
  element.dataset.gameId = GAME_ID;
  element.setAttribute('aria-label', GAME_DISPLAY_NAME);
  const stage = document.createElement('div'); stage.className = 'acpc-scene';
  element.replaceChildren(stage);
  let controls, scene, controller, releaseFonts = () => {}, disposed = false;
  let initialSplash = true;
  let applyingPreferences = true, initializationError = null;
  let preferences = { sound: true, music: true, effects: true, turbo: false };
  let savedPreferences = '';
  try {
    const saved = JSON.parse(storage.getItem('acpc.preferences.v1'));
    if (saved && typeof saved === 'object') {
      for (const key of Object.keys(preferences)) {
        if (typeof saved[key] === 'boolean') preferences[key] = saved[key];
      }
    }
  } catch { /* Cosmetic preferences cannot block or authorize a wager. */ }
  const api = createGameApi(transport, { basePath: apiBase });
  try {
    const response = await fetch(new URL(`${assetBase.replace(/\/$/, '')}/manifest.json`, document.baseURI), { signal: abort.signal });
    if (!response.ok) throw new Error('Original game resources could not be loaded.');
    let manifest = originalUrls(await response.json(), assetBase);
    for (const decorate of [withGameBranding, withGameMusic, withOriginalSounds,
      withGameEnvironment, withGameCabinet, withOriginalArtwork]) {
      manifest = decorate(manifest, assetBase, document.baseURI);
    }
    if (manifest.originalBuild !== 'amazingCatchPowerCombo_JFTW_1_2_4_10') throw new Error('The original game resource version differs.');
    const english = { ...ENGLISH, gameName: GAME_DISPLAY_NAME };
    controls = createControls(element, { mediaManifest: manifest, english,
      onAction(action, detail = {}) {
        if (disposed) return;
        switch (action) {
          case 'spin': void controller?.spin(); break;
          case 'recover':
            if (controller) void controller.recover();
            else location.reload();
            break;
          case 'wager': controller?.setWager(detail.wagerMinor); break;
          case 'autoplay': controller?.startAuto(detail); break;
          case 'stop-autoplay': controller?.stopAuto(); break;
          case 'turbo': controller?.setTurbo(detail.value); break;
          case 'sound': controller?.setSound(detail.value); break;
          case 'music': controller?.setMusic(detail.value); break;
          case 'effects': controller?.setEffects(detail.value); break;
          case 'menu-sound': scene?.playMenuSound(); break;
          case 'pause': controller?.setPaused(initialSplash || !!detail.value); break;
          case 'continue':
            void scene?.unlockAudio(); scene?.continue();
            break;
          case 'fullscreen':
            if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
            else void element.requestFullscreen?.().catch(() => {});
            break;
        }
      },
    });
    controls.showLoading(0);
    releaseFonts = await loadInterfaceFonts(manifest);
    scene = await createScene(stage, { mediaManifest: manifest, presentationStorage: storage,
      onProgress: value => controls.showLoading(value),
      onCue(name, detail) {
        if (disposed) return;
        if (name === 'layout') controls?.setLayout(detail);
        if (name === 'continue-required') controls?.setContinue(true, detail?.kind);
        if (name === 'continue-complete') controls?.setContinue(false);
        if (name === 'intro') {
          controls?.setContinue(!!detail?.visible, 'startup');
          if (!detail?.visible) { initialSplash = false; controller?.setPaused(controls?.modalOpen ?? false); }
        }
        onPresentation(name, detail);
      },
    });
    controller = createController({ api, scene, storage,
      onChange(state) {
        if (disposed) return;
        element.dataset.phase = state.phase;
        if (state.session) {
          element.dataset.revision = String(state.session.revision);
          element.dataset.rows = state.session.feature?.active.includes('giantReels') ? '6' : '4';
          element.dataset.bonus = String(!!state.session.feature);
        }
        controls.update(state);
        if (!applyingPreferences) {
          const serialized = JSON.stringify({ sound: state.sound, music: state.music,
            effects: state.effects, turbo: state.turbo });
          if (serialized !== savedPreferences) {
            try { storage.setItem('acpc.preferences.v1', serialized); savedPreferences = serialized; } catch {}
          }
        }
      },
    });
    controller.setSound(preferences.sound);
    controller.setMusic(preferences.music);
    controller.setEffects(preferences.effects);
    controller.setTurbo(preferences.turbo);
    applyingPreferences = false;
    controller.setPaused(true);
    await controller.initialize();
    controls.hideLoading();
    controls.setLayout(scene.layout);
    if (controller.state.phase === 'ready') scene.showIntro(true);
    else { initialSplash = false; controller.setPaused(false); }
  } catch (error) {
    controller?.destroy(); scene?.destroy(); controller = null; scene = null;
    releaseFonts(); releaseFonts = () => {}; abort.abort();
    if (!controls) throw error;
    initialSplash = false;
    initializationError = { phase: 'error', session: null, wagerMinor: 100, winMinor: 0,
      autoRemaining: 0, sound: preferences.sound, music: preferences.music,
      effects: preferences.effects, turbo: preferences.turbo, paused: true,
      recoveryPending: false, error: { mode: 'technical', code: 'initialization-failed', admitted: false,
        message: 'The game resources could not be loaded. Reload to try again.' } };
    controls.hideLoading(); controls.setContinue(false); controls.update(initializationError);
  }
  return Object.freeze({
    get state() { return controller?.state ?? structuredClone(initializationError); },
    get diagnostics() { return scene?.diagnostics ?? { ready: false }; },
    destroy() {
      if (disposed) return; disposed = true; abort.abort();
      controller?.destroy(); scene?.destroy(); controls?.destroy(); releaseFonts();
      element.replaceChildren(); element.classList.remove('acpc-root');
    },
  });
}

export default mountPowerCombo;
