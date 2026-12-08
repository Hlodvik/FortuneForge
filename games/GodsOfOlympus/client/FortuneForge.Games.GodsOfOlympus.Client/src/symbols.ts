import { CLASSIC_SLOT_SYMBOL_SET_ID } from '@fortuneforge/slot-game-runtime/symbols'
import type { SlotSymbolSet } from '@fortuneforge/slot-client-core'
import ambrosiaFlame from './assets/art/optimized/ambrosia-flame.png'
import aresHelmetMedallion from './assets/art/optimized/ares-helmet-medallion.png'
import athenaOwlMedallion from './assets/art/optimized/athena-owl-medallion.png'
import drachmaToken from './assets/art/optimized/drachma-token.png'
import hermesWingMedallion from './assets/art/optimized/hermes-wing-medallion.png'
import lightningVolley from './assets/art/optimized/lightning-volley.png'
import scatterEagle from './assets/art/optimized/olympian-scatter-eagle-v1.webp'
import amethyst from './assets/art/symbols/amethyst-trillion-v1.png'
import crystal from './assets/art/symbols/crystal-round-v1.png'
import emerald from './assets/art/symbols/emerald-pear-v1.png'
import ruby from './assets/art/symbols/ruby-diamond-v3.png'
import sapphire from './assets/art/symbols/sapphire-classic-v1.png'
import poseidonWaveMedallion from './assets/art/optimized/poseidon-wave-medallion.png'
import thunderboltShield from './assets/art/optimized/thunderbolt-shield.png'
import zeusGauntlet from './assets/art/optimized/zeus-gauntlet.png'
import drachmaHoard from './assets/art/symbols/drachma-hoard-v3.png'
import ring from './assets/art/symbols/greek-signet-v1.png'
import hermesSandals from './assets/art/symbols/hermes-sandals-v1.png'
import crown from './assets/art/reference/crown.png'
import multiplierGreen from './assets/art/reference/multiplier-green.png'
import multiplierBlue from './assets/art/reference/multiplier-blue.png'
import multiplierPurple from './assets/art/reference/multiplier-purple.png'
import multiplierRed from './assets/art/reference/multiplier-red.png'
import wildOrb from './assets/art/reference/wild-orb.png'
import { createThemedSymbolSet } from '@fortuneforge/slot-game-runtime/symbols'
import { GODS_TUMBLE_MULTIPLIERS } from './tumble'

const baseSymbols = createThemedSymbolSet({
  id: 'gods-of-olympus-symbols-v3',
  serverSymbolSetId: CLASSIC_SLOT_SYMBOL_SET_ID,
  symbols: {
    '2': { label: 'Greek gold hoard', image: drachmaHoard },
    '3': { label: 'Olympian emerald', image: emerald },
    '4': { label: 'Greek owl signet ring', image: ring },
    '5': { label: 'Olympian ruby', image: ruby },
    '6': { label: 'Hermes winged sandals', image: hermesSandals },
    '7': { label: 'Golden Olympian crown', image: crown },
    ACE: { label: 'Olympian wild orb', image: wildOrb },
    FREE: { label: 'Golden eagle scatter', image: scatterEagle },
    POWER: { label: 'Thunderbolt power shield', image: thunderboltShield },
    BOLT: { label: 'Ambrosia flame', image: ambrosiaFlame },
    BANANA: { label: 'Lightning volley', image: lightningVolley },
    PAW: { label: 'Gauntlet of Zeus tribute', image: zeusGauntlet },
    SEAL_SYNC: { label: 'Athena strategy medallion', image: athenaOwlMedallion },
    SEAL_ROWS: { label: 'Poseidon tide medallion', image: poseidonWaveMedallion },
    SEAL_PAW: { label: 'Ares fury medallion', image: aresHelmetMedallion },
    SEAL_RAND: { label: 'Hermes fortune medallion', image: hermesWingMedallion },
  },
  additionalSymbols: {
    '8': { label: 'Olympian sapphire', image: sapphire },
    A: { label: 'Olympian amethyst', image: amethyst },
    J: { label: 'White Olympian crystal', image: crystal },
  },
  valueToken: { label: 'drachma', image: drachmaToken },
  energyEarnLabel: '+1 divine favor',
  collectorFirstValue: 'claims drachmas',
  collectorSecondValue: 'double tribute',
  freeRequiredLabel: '4+',
  freeAwardLabel: '6 Olympian Trials',
  collectionRequiredCount: 28,
  collectionAwardLabels: {
    SEAL_SYNC: '6 Athena spins',
    SEAL_ROWS: '6 Poseidon spins',
    SEAL_PAW: '6 Ares spins',
    SEAL_RAND: '6 Hermes spins',
  },
})

export const GODS_OF_OLYMPUS_SYMBOLS: SlotSymbolSet = {
  ...baseSymbols,
  guideNote: 'Saved Trials use their original line awards. Trident Wilds pay naturally on three or five symbols and substitute only on five-symbol paylines. Four-symbol wins award no special points.',
  guideEntries: baseSymbols.guideEntries.filter(entry => entry.symbol !== 'BOLT' && entry.symbol !== 'PAW' && !entry.symbol.startsWith('RAND_'))
    .map(entry => entry.symbol === 'ACE' ? { ...entry, firstLabel: '3' }
      : entry.symbol === 'POWER' ? { ...entry, firstValue: '2×', secondValue: '4×' } : entry),
  definitions: {
    ...baseSymbols.definitions,
    ACE: { ...baseSymbols.definitions.ACE, id: 'ACE', label: 'Olympian wild orb', image: wildOrb, valueLabel: 'WILD' },
    ...Object.fromEntries(Object.entries(GODS_TUMBLE_MULTIPLIERS).map(([id, value], index) => [
      id, { id, label: `Zeus multiplier, ${value} times`, image: [multiplierGreen, multiplierBlue, multiplierPurple, multiplierRed][index],
        valueLabel: `${value}×` },
    ])),
  },
}
