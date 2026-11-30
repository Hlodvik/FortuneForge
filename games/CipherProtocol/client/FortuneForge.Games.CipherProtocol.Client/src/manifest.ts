import image from './assets/backdrop.png?no-inline'
import { GAME_ID, GAME_TITLE } from './contracts.js'
/** Lobby and routing metadata only. The package's browser entry owns the actual game. */
export const CIPHER_PROTOCOL_GAME = {
  id: 'cipher-protocol',
  clientKind: 'native' as const,
  routes: { play: '/slots/cipher-protocol', demo: null },
  catalog: { id: 'cipher-protocol', title: GAME_TITLE, shortTitle: GAME_TITLE, description: 'A graphic novel spy operation with charged gadgets, Intel and a persistent vault breach.', image, imagePresentation: 'cover' as const },
  experience: { id: 'cipher-protocol-experience-v1', serverGameId: GAME_ID, shellBackdrop: 'theme' as const },
}
