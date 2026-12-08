import type { SlotSoundCue, SlotSoundSet } from '@fortuneforge/slot-client-core'

const source = (file: string) => new URL(`./assets/audio/${file}`, import.meta.url).href
const effect = (file: string, baseVolume: number, loop = false): SlotSoundCue => ({
  source: source(file), baseVolume, category: 'effect', loop, enabled: true,
})
const result = (file: string, baseVolume: number): SlotSoundCue => ({
  source: source(file), baseVolume, category: 'result', enabled: true,
})
const results: SlotSoundSet['events']['results'] = {
  bonus: ['bonus-entry'], five: ['five-casino-win'], premium: ['premium-win'],
  'single-three': ['low-win'], 'no-win': ['soft-miss'],
}

export const GODS_OF_OLYMPUS_SOUNDS: SlotSoundSet = {
  id: 'gods-of-olympus-audio-v6',
  cues: {
    ambience: { ...effect('gates-idle-music.ogg', 0.168, true), gaplessLoop: true },
    'special-ambience': { ...effect('gates-free-spins-music.ogg', 0.168, true), gaplessLoop: true },
    'button-click': effect('gates-button-click.ogg', 0.65),
    'bet-step': effect('gates-bet-step.ogg', 0.65),
    'lever-pull': effect('gates-spin-launch.ogg', 0.65),
    'reel-spin': effect('gates-reel-spin.ogg', 0.22, true),
    'reel-stop': effect('gates-reel-land.ogg', 0.65),
    'special-reel-spin': effect('gates-reel-spin.ogg', 0.22, true),
    'special-reel-stop': effect('gates-reel-land.ogg', 0.65),
    'collect-sync': effect('gates-multiplier-impact.ogg', 0.7),
    'collect-rows': effect('gates-multiplier-impact.ogg', 0.7),
    'collect-paw': effect('gates-multiplier-impact.ogg', 0.7),
    'collect-rand': effect('gates-multiplier-impact.ogg', 0.7),
    'patron-zeus': effect('gates-patron-power.ogg', 0.75),
    'patron-poseidon': effect('gates-patron-transition.ogg', 0.7),
    'patron-hades': effect('gates-patron-power.ogg', 0.7),
    'multiplier-collect': result('gates-multiplier-collect.ogg', 0.75),
    'tumble-win': result('gates-tumble-win.ogg', 0.8),
    'tumble-clear': result('gates-tumble-clear-1.ogg', 0.65),
    'tumble-clear-2': result('gates-tumble-clear-2.ogg', 0.65),
    'tumble-clear-3': result('gates-tumble-clear-3.ogg', 0.65),
    'tumble-drop': effect('gates-reel-land.ogg', 0.65),
    'tumble-drop-2': effect('gates-tumble-drop-2.ogg', 0.65),
    'tumble-drop-3': effect('gates-tumble-drop-3.ogg', 0.65),
    'scatter-land': result('gates-scatter-land.ogg', 0.7),
    'bonus-retrigger': result('gates-bonus-entry.ogg', 0.75),
    'big-win': result('gates-big-win.ogg', 0.75),
    'mega-win': result('gates-mega-win.ogg', 0.75),
    'legendary-win': result('gates-legendary-win.ogg', 0.75),
    'ultimate-win': result('gates-ultimate-win.ogg', 0.75),
    'win-count': { ...result('gates-win-count.ogg', 0.35), loop: true },
    'low-win': result('gates-win-small.ogg', 0.7),
    'premium-win': result('gates-win-medium.ogg', 0.75),
    'five-casino-win': result('gates-big-win.ogg', 0.75),
    'triple-sevens': result('gates-mega-win.ogg', 0.75),
    'soft-miss': { ...result('gates-win-small.ogg', 0), enabled: false },
    'bonus-entry': result('gates-bonus-entry.ogg', 0.75),
    'bonus-complete': result('gates-win-medium.ogg', 0.75),
  },
  events: {
    themeSuite: true, ambience: 'ambience', specialAmbience: 'special-ambience',
    buttonClick: 'button-click', betStep: 'bet-step', leverPull: 'lever-pull',
    reelSpin: 'reel-spin', reelStop: 'reel-stop',
    specialReelSpin: 'special-reel-spin', specialReelStop: 'special-reel-stop',
    collectionArrival: { sync: 'collect-sync', rows: 'collect-rows', paw: 'collect-paw', rand: 'collect-rand' },
    tripleSevens: 'triple-sevens', bonusComplete: 'bonus-complete',
    results, specialResults: results,
  },
}

