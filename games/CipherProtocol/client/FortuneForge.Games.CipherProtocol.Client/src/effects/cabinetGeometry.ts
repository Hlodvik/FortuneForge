import type { Position } from '../contracts.js'

export const CABINET_VIEWBOX_SIZE = 500
export const CABINET_CELL = Object.freeze({ width: 92, height: 84 })
export const CABINET_REEL_WINDOW = Object.freeze({ x: 20, y: 143, width: 460, height: 334 })
export const cabinetPoint = ({ reel, row }: Position) => ({ x: 66 + reel * CABINET_CELL.width, y: 185 + row * CABINET_CELL.height })
export const cabinetBayPoint = (reel: number) => ({ x: reel * 92.5 + 69, y: 55 })
