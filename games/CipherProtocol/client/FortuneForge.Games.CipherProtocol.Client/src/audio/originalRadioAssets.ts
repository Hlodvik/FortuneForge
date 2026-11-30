import type { CabinetSound } from './types.js'
import type { ReferenceBinding } from './referenceVoiceBank.js'

const files = import.meta.glob<string>('../assets/audio/original-radio/*.ogg', { eager: true, query: '?no-inline', import: 'default' })
export const ORIGINAL_RADIO_AUDIO_ASSETS: Readonly<Record<string, { url: string }>> = Object.freeze(Object.fromEntries(
  Object.entries(files).map(([path, url]) => [`original-radio.${path.split('/').pop()!.replace(/\.ogg$/, '')}`, { url }]),
))
export const ORIGINAL_RADIO_ROLE_BINDINGS: Readonly<Partial<Record<CabinetSound, ReferenceBinding>>> = Object.freeze({
  'radio-excellent': { clips: ['original-radio.excellent'], gain: 1.35, restart: true },
  'radio-secured': { clips: ['original-radio.secured'], gain: 1.35, restart: true },
  'radio-success': { clips: ['original-radio.success'], gain: 1.35, restart: true },
})
