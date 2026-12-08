import type { Position } from '../contracts.js'

export type CabinetRect = { x: number; y: number; width: number; height: number }
export type CabinetGeometry = { width: number; height: number; ready: boolean; cells: CabinetRect[][]; bays: CabinetRect[]; reelWindow: CabinetRect }
const emptyRect: CabinetRect = { x: 0, y: 0, width: 0, height: 0 }
// Until the layout effect measures the real grid, overlays remain hidden.
export const EMPTY_CABINET_GEOMETRY: CabinetGeometry = { width: 1, height: 1, ready: false, cells: [], bays: [], reelWindow: emptyRect }

/** CSS owns layout. Every overlay uses the laid-out cell boxes, including padding and borders. */
export function buildCabinetGeometry(viewport: DOMRectReadOnly, cells: { position: Position; box: DOMRectReadOnly }[], bays: DOMRectReadOnly[]): CabinetGeometry {
  if (viewport.width <= 0 || viewport.height <= 0 || cells.length !== 20 || bays.length !== 5) return EMPTY_CABINET_GEOMETRY
  const relative = (box: DOMRectReadOnly): CabinetRect => ({ x: box.x - viewport.x, y: box.y - viewport.y, width: box.width, height: box.height })
  const grid: CabinetRect[][] = Array.from({ length: 5 }, () => [])
  for (const { position, box } of cells) grid[position.reel][position.row] = relative(box)
  const boxes = grid.flat(), left = Math.min(...boxes.map(box => box.x)), top = Math.min(...boxes.map(box => box.y))
  return { width: viewport.width, height: viewport.height, ready: true, cells: grid, bays: bays.map(relative),
    reelWindow: { x: left, y: top, width: Math.max(...boxes.map(box => box.x + box.width)) - left, height: Math.max(...boxes.map(box => box.y + box.height)) - top } }
}

export function cabinetCell({ reel, row }: Position, geometry: CabinetGeometry): CabinetRect {
  const column = geometry.cells[reel]
  if (!column?.length) return emptyRect
  if (row >= 0 && row < column.length) return column[row]
  // Refill glyphs begin one real row above the measured window.
  const anchor = row < 0 ? column[0] : column[column.length - 1]
  const pitch = column.length > 1 ? column[1].y - column[0].y : anchor.height
  return { ...anchor, y: anchor.y + (row < 0 ? row : row - column.length + 1) * pitch }
}
const center = (box: CabinetRect) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
export const cabinetPoint = (position: Position, geometry: CabinetGeometry) => center(cabinetCell(position, geometry))
export const cabinetBay = (reel: number, geometry: CabinetGeometry) => geometry.bays[reel] ?? emptyRect
export const cabinetBayPoint = (reel: number, geometry: CabinetGeometry) => center(cabinetBay(reel, geometry))
export function cabinetColumn(reel: number, geometry: CabinetGeometry): CabinetRect {
  const first = cabinetCell({ reel, row: 0 }, geometry), last = cabinetCell({ reel, row: 3 }, geometry)
  return { ...first, height: last.y + last.height - first.y }
}
