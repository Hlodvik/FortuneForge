import { useId } from 'react'
import { ROAD_DIRECTIONS, roadTilePorts, type RoadDirection, type RoadTile } from './road'
import { CROOKED_ROAD_ARTWORK } from './symbols'

function artworkRotation(openEdges: readonly RoadDirection[], ports: readonly RoadDirection[]): number {
  for (let turns = 0; turns < 4; turns++) {
    if (openEdges.every(edge => ports.includes(ROAD_DIRECTIONS[(ROAD_DIRECTIONS.indexOf(edge) + turns) % 4]!))) return turns * 90
  }
  return 0
}

/** Orient the illustrated pieces using the authoritative tile's open edges. */
export function RoadTileDrawing({ tile }: { tile: RoadTile }) {
  const id = `road-stone-${useId().replaceAll(':', '')}`
  const ports = roadTilePorts(tile)
  const rotation = artworkRotation(tile.kind === 'straight' ? ['north', 'south']
    : tile.kind === 'junction' ? ['east', 'south', 'west'] : ['north', 'east'], ports)

  if (tile.kind !== 'corner') return <span className="crooked-road__tile" data-kind={tile.kind}
    data-art="illustrated" data-ports={ports.join(' ')} aria-hidden="true">
    <svg className="road-tile-drawing" viewBox="32 32 192 192" focusable="false" style={{ overflow: 'hidden' }}>
      <image href={CROOKED_ROAD_ARTWORK.roadTiles[tile.kind]} width="256" height="256"
        transform={`rotate(${rotation} 128 128)`} />
    </svg>
  </span>

  // The supplied corner art had a third opening. Reuse the approved slate,
  // foliage and cobblestone textures inside a true two-ended curved road.
  return <span className="crooked-road__tile" data-kind={tile.kind} data-art="illustrated"
    data-ports={ports.join(' ')} aria-hidden="true">
    <svg className="road-tile-drawing" viewBox="0 0 100 100" focusable="false">
      <defs>
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#fff0a0" /><stop offset=".28" stopColor="#bd821f" />
          <stop offset=".6" stopColor="#f4c558" /><stop offset="1" stopColor="#7a4c18" />
        </linearGradient>
        <clipPath id={`${id}-edge`}><rect x="1" y="1" width="98" height="98" rx="14" /></clipPath>
        <pattern id={`${id}-pavers`} width="12" height="12" patternUnits="userSpaceOnUse">
          <image href={CROOKED_ROAD_ARTWORK.roadTiles.straight} x="-56" y="-26" width="128" height="128" />
        </pattern>
      </defs>
      <g clipPath={`url(#${id}-edge)`} transform={`rotate(${rotation} 50 50)`}>
        <svg width="100" height="100" viewBox="58 64 40 40" preserveAspectRatio="none">
          <image href={CROOKED_ROAD_ARTWORK.roadTiles.straight} width="256" height="256" />
        </svg>
        <rect x="3" y="3" width="94" height="94" rx="12" fill="none" stroke="#3d2412" strokeWidth="6" />
        <rect x="3" y="3" width="94" height="94" rx="12" fill="none" stroke={`url(#${id}-rim)`} strokeWidth="3" />
        <path d="M50 -2V28Q50 50 72 50H102" fill="none" stroke="#14321e" strokeWidth="23" />
        <path d="M50 -2V28Q50 50 72 50H102" fill="none" stroke="#704312" strokeWidth="18" />
        <path d="M50 -2V28Q50 50 72 50H102" fill="none" stroke={`url(#${id}-rim)`} strokeWidth="15" />
        <path d="M50 -2V28Q50 50 72 50H102" fill="none" stroke={`url(#${id}-pavers)`} strokeWidth="11" />
        <g fill="none" stroke="#6f4c16" strokeWidth=".8" opacity=".75">
          <path d="M43 9H57M43 21H57M43 32L57 29M47 45L58 36M60 56L65 43M76 43V57M89 43V57" />
        </g>
        <g fill="none" stroke={`url(#${id}-rim)`} strokeWidth="1.6" strokeLinecap="round">
          <path d="M9 23V12Q9 9 12 9H23M77 91H88Q91 91 91 88V77M9 77V88Q9 91 12 91H23" />
          <path d="M11 22L22 11M78 89L89 78M11 78L22 89" />
        </g>
      </g>
    </svg>
  </span>
}
