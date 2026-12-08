import { useSlotDialog } from '@fortuneforge/slot-client-core'
import './olympusAudioSettings.css'

type Props = {
  open: boolean; volume: number; musicMuted: boolean; muted: boolean
  onClose: () => void; onVolumeChange: (volume: number) => void
  onToggleMusic: () => void; onToggleMuted: () => void
}

export function OlympusAudioSettings(props: Props) {
  const panel = useSlotDialog(props.open, props.onClose)
  if (!props.open) return null
  return <div className="olympus-audio-scrim" onMouseDown={event => { if (event.target === event.currentTarget) props.onClose() }}>
    <section ref={panel} className="olympus-audio" role="dialog" aria-modal="true" aria-labelledby="olympus-audio-title" tabIndex={-1}>
      <button type="button" className="olympus-audio__close" aria-label="Close sound settings" onClick={props.onClose}>×</button>
      <h2 id="olympus-audio-title">Sound</h2>
      <label className="olympus-audio__volume" htmlFor="olympus-volume"><span>Volume</span><output>{props.volume}%</output></label>
      <input id="olympus-volume" type="range" min="0" max="100" step="1" value={props.volume}
        aria-valuetext={`${props.volume} percent`} onChange={event => props.onVolumeChange(Number(event.currentTarget.value))} />
      <label className="olympus-audio__toggle"><span>Mute music</span><input type="checkbox" checked={props.musicMuted} onChange={props.onToggleMusic} /><i aria-hidden="true" /></label>
      <label className="olympus-audio__toggle"><span>Mute all</span><input type="checkbox" checked={props.muted} onChange={props.onToggleMuted} /><i aria-hidden="true" /></label>
    </section>
  </div>
}
