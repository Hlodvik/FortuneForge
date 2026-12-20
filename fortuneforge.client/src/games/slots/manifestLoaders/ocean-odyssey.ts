import { adoptPackagedSlotGameManifest } from '../shared/slotGameManifest'

export const loadSlotManifest = () =>
  import('@fortuneforge/games-ocean-odyssey/manifest').then((module) => adoptPackagedSlotGameManifest(module.OCEAN_ODYSSEY_SLOT_GAME))
