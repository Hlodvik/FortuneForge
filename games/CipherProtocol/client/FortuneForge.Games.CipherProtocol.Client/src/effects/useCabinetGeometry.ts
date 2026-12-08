import { useLayoutEffect, useRef, useState } from 'react'
import { buildCabinetGeometry, EMPTY_CABINET_GEOMETRY } from './cabinetGeometry.js'

export function useCabinetGeometry() {
  const playfieldRef = useRef<HTMLDivElement>(null)
  const [geometry, setGeometry] = useState(EMPTY_CABINET_GEOMETRY)
  useLayoutEffect(() => {
    const playfield = playfieldRef.current
    if (!playfield) return
    const cells = [...playfield.querySelectorAll<HTMLElement>('.cp-cell[data-reel][data-row]')]
    const bays = [...playfield.querySelectorAll<HTMLElement>('.cp-bay')]
    const measure = () => {
      const next = buildCabinetGeometry(playfield.getBoundingClientRect(), cells.map(cell => ({
        position: { reel: Number(cell.dataset.reel), row: Number(cell.dataset.row) }, box: cell.getBoundingClientRect(),
      })), bays.map(bay => bay.getBoundingClientRect()))
      setGeometry(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const element of [playfield, ...cells, ...bays]) observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return { playfieldRef, geometry }
}
