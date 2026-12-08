import { useId } from 'react'

/** The captured reference uses an arched Dalek heading with layered gold lettering. */
export function OlympusCongratulations() {
  const id = useId().replace(/:/g, '')
  return <svg className="olympus-congratulations" viewBox="0 0 1200 205" aria-hidden="true">
    <defs>
      <path id={`${id}-arc`} d="M 50 173 Q 600 14 1150 173" />
      <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fffac2" /><stop offset=".36" stopColor="#fff286" />
        <stop offset=".5" stopColor="#ffc902" /><stop offset=".78" stopColor="#f2a810" /><stop offset="1" stopColor="#fff18b" />
      </linearGradient>
    </defs>
    <g fontFamily="Olympus Dalek, serif" fontWeight="700" fontSize="112" textAnchor="middle" strokeLinejoin="round" paintOrder="stroke fill">
      <text stroke="#190c12" strokeWidth="16" fill="#89391e" transform="translate(0 9)"><textPath href={`#${id}-arc`} startOffset="50%" textLength="1080" lengthAdjust="spacingAndGlyphs">Congratulations!</textPath></text>
      <text stroke="#934224" strokeWidth="10" fill="#efe96d" transform="translate(0 3)"><textPath href={`#${id}-arc`} startOffset="50%" textLength="1080" lengthAdjust="spacingAndGlyphs">Congratulations!</textPath></text>
      <text stroke="#fff1a0" strokeWidth="3" fill={`url(#${id}-gold)`}><textPath href={`#${id}-arc`} startOffset="50%" textLength="1080" lengthAdjust="spacingAndGlyphs">Congratulations!</textPath></text>
    </g>
  </svg>
}
