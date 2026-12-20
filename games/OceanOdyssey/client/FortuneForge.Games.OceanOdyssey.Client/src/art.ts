import blue from './assets/prismfall/blue.webp'
import sun from './assets/prismfall/sun.webp'
import gold from './assets/prismfall/gold.webp'
import green from './assets/prismfall/green.webp'
import planet from './assets/prismfall/planet.webp'
import seven from './assets/prismfall/seven.webp'
import supernova from './assets/prismfall/supernova.webp'
import violet from './assets/prismfall/violet.webp'
import wild from './assets/prismfall/wild.webp'
import type { Gem } from './contract.js'

export const art: Record<Gem, string> = { blue, crown: sun, gold, green, orange: planet, seven, supernova, violet, wild }

// An opening illustration only. Placed wagers always replace it with settled server windows.
export const opening: Gem[][] = [
  ['violet', 'supernova', 'gold'], ['blue', 'green', 'orange'], ['crown', 'wild', 'violet'],
  ['gold', 'orange', 'blue'], ['green', 'violet', 'supernova'],
]
