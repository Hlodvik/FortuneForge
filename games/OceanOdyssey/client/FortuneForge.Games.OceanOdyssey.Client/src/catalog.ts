import image from './assets/prismfall/orbit.webp'

const id = 'ocean-odyssey'
const title = 'Prismfall'

export const OCEAN_ODYSSEY_CATALOG = {
  id,
  title,
  shortTitle: title,
  description: 'Match gems from either end of the reels. Expanding wilds lock in place for a respin.',
  image,
  imagePresentation: 'cover' as const,
}

export const OCEAN_ODYSSEY_SLOT_GAME = {
  id,
  clientKind: 'native' as const,
  routes: { play: `/slots/${id}`, demo: null },
  catalog: OCEAN_ODYSSEY_CATALOG,
  experience: { id: `${id}-experience-v1`, serverGameId: 'ocean-odyssey-v1', shellBackdrop: 'theme' as const },
}

