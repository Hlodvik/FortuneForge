import './MusicToggle.css'

export function MusicToggle({ muted, onToggle }: { muted: boolean; onToggle: () => void }) {
  return <button className="cp-music-toggle" type="button" onClick={onToggle} aria-label={muted ? 'Unmute music (M)' : 'Mute music (M)'} aria-pressed={muted} title={muted ? 'Unmute music (M)' : 'Mute music (M)'}>
    <svg className="cp-music-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path className="cp-music-note" d="M9 17V5l11-2v12M9 9l11-2" />
      <ellipse className="cp-music-note-head" cx="6" cy="17" rx="3" ry="2" />
      <ellipse className="cp-music-note-head" cx="17" cy="15" rx="3" ry="2" />
      {muted && <path className="cp-music-slash" d="M3 3l18 18" />}
    </svg>
  </button>
}
