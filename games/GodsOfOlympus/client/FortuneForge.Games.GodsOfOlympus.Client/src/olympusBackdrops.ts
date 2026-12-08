import { GODS_OF_OLYMPUS_CABINET_THEME } from './cabinetTheme'
import type { OlympusGod } from './divine'
import zeusSkyCourt from './assets/art/backgrounds/zeus-sky-court-v1.png'
import poseidonPalace from './assets/art/backgrounds/poseidon-abyssal-palace-v1.png'
import hadesKingdom from './assets/art/backgrounds/hades-styx-kingdom-v1.png'

export const OLYMPUS_FEATURE_BACKDROPS: Readonly<Partial<Record<OlympusGod, string>>> = {
  zeus: zeusSkyCourt,
  poseidon: poseidonPalace,
  hades: hadesKingdom,
}

export function olympusBackdrop(god?: OlympusGod | null) {
  return (god ? OLYMPUS_FEATURE_BACKDROPS[god] : undefined) ?? GODS_OF_OLYMPUS_CABINET_THEME.pageBackdropImage
}
