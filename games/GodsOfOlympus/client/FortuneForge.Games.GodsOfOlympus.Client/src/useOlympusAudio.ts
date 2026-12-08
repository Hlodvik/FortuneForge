import { useCallback, useEffect, useRef, useState } from 'react'
import { useSlotAudio } from '@fortuneforge/slot-client-core'
import { GODS_OF_OLYMPUS_SOUNDS } from './sounds'

const musicKey = 'fortuneforge:olympus:music-muted'

/** Music-only muting belongs to this game; the shared audio port owns volume and mute-all. */
export function useOlympusAudio() {
  const audio = useSlotAudio(GODS_OF_OLYMPUS_SOUNDS)
  const [musicMuted, setMusicMuted] = useState(() => {
    try { return localStorage.getItem(musicKey) === 'true' || audio.preferences.mode === 'results-only' }
    catch { return audio.preferences.mode === 'results-only' }
  })
  const muted = useRef(musicMuted)
  useEffect(() => {
    try { localStorage.setItem(musicKey, String(musicMuted)) } catch { /* Storage is optional. */ }
  }, [musicMuted])
  useEffect(() => {
    if (audio.preferences.mode === 'results-only') audio.toggleResultsOnly()
  }, [audio.preferences.mode, audio.toggleResultsOnly])
  const startLoop = useCallback((...args: Parameters<typeof audio.startLoop>) => {
    if (muted.current && (args[0] === 'ambience' || args[0] === 'special-ambience')) return
    return audio.startLoop(...args)
  }, [audio.startLoop])
  const toggleMusicMuted = useCallback(() => {
    const next = !muted.current
    muted.current = next
    setMusicMuted(next)
    if (next) {
      audio.stopLoop('ambience')
      audio.stopLoop('special-ambience')
    }
  }, [audio.stopLoop])
  return { ...audio, startLoop, musicMuted, toggleMusicMuted }
}
