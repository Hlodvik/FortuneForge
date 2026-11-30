import { adoptPackagedSlotGameManifest } from '../shared/slotGameManifest'

export const loadSlotManifest = () => import('@fortuneforge/games-cipher-protocol/manifest')
  .then(module => adoptPackagedSlotGameManifest(module.CIPHER_PROTOCOL_GAME))
