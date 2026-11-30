import type { CabinetSound } from './types.js'
import type { ReferenceAssetPack, ReferenceBinding } from './referenceVoiceBank.js'
import { ORIGINAL_RADIO_AUDIO_ASSETS, ORIGINAL_RADIO_ROLE_BINDINGS } from './originalRadioAssets.js'

// Eager URL imports emit separate package-relative files; they never inline audio bytes.
const files = import.meta.glob<string>('../assets/audio/reference-v20/**/*.ogg', { eager: true, query: '?no-inline', import: 'default' })
export const REFERENCE_AUDIO_ASSETS: Readonly<Record<string, { url: string }>> = Object.freeze(Object.fromEntries(Object.entries(files).map(([path, url]) => [path.split('reference-v20/')[1].replace(/\.ogg$/, '').replace('/', '.'), { url }])))
export const REFERENCE_SILENT_CUES = ['reel-spin', 'emp-charge', 'laser-charge'] as const
const one = (clip: string, gain = 1, restart = false): ReferenceBinding => ({ clips: [clip], gain, restart })
export const REFERENCE_ROLE_BINDINGS: Readonly<Partial<Record<CabinetSound, ReferenceBinding>>> = Object.freeze({
  'reel-land': one('reel.stop'),
  'scatter-land': { clips: [1, 2, 3, 4, 5].map(index => `sfx.scatter-stop-${index}`), gain: 1.2, restart: true },
  'gadget-reveal': one('sfx.gadget-reveal', 1, true),
  'shutter-open': { ...one('sfx.shutter-open', 1, true), debounceMs: 60 }, 'shutter-close': { ...one('sfx.shutter-close', 1, true), debounceMs: 60 },
  'paper-flick': { ...one('sfx.intel-throw'), debounceMs: 40 }, 'paper-land': { ...one('sfx.intel-land', 1, true), debounceMs: 40 },
  'chip-win': one('sfx.chip-win'), 'chip-land': one('sfx.chip-land', 1, true), 'upgrade-stamp': one('sfx.shutter-upgrade', 1, true),
  'drone-rotor': one('sfx.drone-props', 1, true), 'rocket-whoosh': one('sfx.drone-rockets'), 'rocket-impact': one('sfx.drone-rockets-explosion', 1, true),
  'emp-strike': one('sfx.emp-strike', 1, true), 'hacker-code': one('sfx.hacker-code-rain', 1, true), 'laser-zap': one('sfx.laser-zap', 1, true),
  split: one('sfx.symbol-split', 1, true), tumble: one('sfx.tumble', 1, true), 'way-pay': { ...one('sfx.way-pay'), debounceMs: 40 },
  'bonus-trigger': one('sfx.scatter-trigger'), 'bonus-award': one('sfx.scatter-stop-5', 1.2), transition: one('sfx.bonus-transition', 1, true),
  'win-count': { clips: ['winlevels.count-up-loop'], loop: true, releaseMs: 200 },
  'outro-count': { clips: ['winlevels.count-up-loop'], loop: true, releaseMs: 200 },
  'win-music': { clips: ['winlevels.music-loop'], gain: .6, loop: true, releaseMs: 300 },
  'win-end': one('winlevels.count-up-end', .6), 'outro-end': one('winlevels.count-up-end', .6), 'win-music-end': one('winlevels.music-end'),
  'tier-big': one('winlevels.big-win-pop'), 'tier-mega': one('winlevels.mega-win-pop'), 'tier-epic': one('winlevels.epic-win-pop'), 'tier-max': one('winlevels.epic-win-pop'),
  'ui-click': one('ui.click', .3), 'bet-tick': { ...one('ui.bet-tick', .3, true), debounceMs: 15 }, 'ui-close': one('ui.close', .3), 'bonus-open': one('ui.bonus-open', .3),
  'ui-confirm': one('ui.confirm', .3), 'spin-press': one('ui.spin-button', .9), 'bonus-dismiss': one('sfx.click', 1, true),
  anticipation: { clips: ['sfx.anticipation'], loop: true, releaseMs: 250 }, 'laser-banner': one('sfx.laser-banner-pop-up', 1, true),
})

export const GAME_AUDIO_ASSETS = Object.freeze({ ...REFERENCE_AUDIO_ASSETS, ...ORIGINAL_RADIO_AUDIO_ASSETS })
export const GAME_ROLE_BINDINGS = Object.freeze({ ...REFERENCE_ROLE_BINDINGS, ...ORIGINAL_RADIO_ROLE_BINDINGS })
type EncodedEntry = { state: 'loading' | 'ready' | 'failed'; promise: Promise<ArrayBuffer | undefined> }
const encoded = new Map<string, EncodedEntry>()
function loadEncoded(id: string): Promise<ArrayBuffer | undefined> {
  const clip = GAME_AUDIO_ASSETS[id]
  if (!clip) return Promise.resolve(undefined)
  let entry = encoded.get(clip.url)
  if (entry?.state === 'failed') { encoded.delete(clip.url); entry = undefined }
  if (!entry) {
    const created: EncodedEntry = { state: 'loading', promise: Promise.resolve(undefined) }
    created.promise = fetch(clip.url, { cache: 'force-cache', priority: 'low' }).then(response => {
      if (!response.ok) throw new Error('Audio asset unavailable')
      return response.arrayBuffer()
    }).then(bytes => { created.state = 'ready'; return bytes }).catch(() => { created.state = 'failed'; return undefined })
    encoded.set(clip.url, created); entry = created
  }
  return entry.promise
}
export const preloadReferenceAudio = () => Promise.all(Object.keys(GAME_AUDIO_ASSETS).map(loadEncoded)).then(() => {})
export const referenceAudioAssetStatus = () => ({ total: Object.keys(GAME_AUDIO_ASSETS).length, reference: Object.keys(REFERENCE_AUDIO_ASSETS).length, original: Object.keys(ORIGINAL_RADIO_AUDIO_ASSETS).length, ready: [...encoded.values()].filter(entry => entry.state === 'ready').length, failed: [...encoded.values()].filter(entry => entry.state === 'failed').length, pending: [...encoded.values()].filter(entry => entry.state === 'loading').length })
export const REFERENCE_AUDIO_PACK: ReferenceAssetPack = {
  clips: GAME_AUDIO_ASSETS, roles: GAME_ROLE_BINDINGS,
  music: { base: 'music.base-game-loop', bonus: 'music.free-spin-loop', gain: .68, crossfadeMs: 600, duckMs: 250 },
  mix: { masterGain: .5, effectsGain: 1, musicGain: .7 },
  loadEncoded,
}
