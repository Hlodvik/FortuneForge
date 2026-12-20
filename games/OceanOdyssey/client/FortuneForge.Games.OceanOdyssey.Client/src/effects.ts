import type { Gem, Rules, Step } from './contract.js'

type Accent = { tone: string; rays: number }
const accents: Record<Gem, Accent> = {
  violet: { tone: '#da66ff', rays: 4 }, blue: { tone: '#28ceff', rays: 8 },
  orange: { tone: '#ff926d', rays: 0 }, green: { tone: '#42ffaf', rays: 6 },
  gold: { tone: '#ffd236', rays: 9 }, seven: { tone: '#ff583e', rays: 12 }, supernova: { tone: '#ff2675', rays: 18 },
  crown: { tone: '#ffad21', rays: 14 }, wild: { tone: '#ff9dea', rays: 8 },
}
export const expansionTime = (fast: boolean) => fast ? 830 : 1300
export const cueRate = (fast: boolean) => fast ? .72 : 1
export type Point = { column: number; row: number }
export type Trail = Accent & { cells: Point[]; value: number; start: number }
export type Sequence = { trails: Trail[]; duration: number; tiers: number; rate: number }

export function winSequence(step: Step, rules: Rules, fast: boolean): Sequence {
  const rate = cueRate(fast)
  const count = step.wins.length
  const spacing = Math.min(330, 1950 / Math.max(1, count - 1))
  const trails = step.wins.map((win, i) => {
    const cells = Array.from({ length: win.count }, (_, n) => {
      const column = win.direction === 'left' ? n : 4 - n
      return { column, row: rules.lines[win.line][column] }
    })
    return { cells, ...accents[win.symbol], start: i * spacing, value: win.awardPoints * rules.pointValueInCents / 100 }
  })
  const tiers = count >= 6 ? 3 : count >= 4 ? 2 : count >= 3 ? 1 : 0
  const duration = (Math.max(0, count - 1) * spacing + 1300) * rate
  return { trails, duration, tiers, rate }
}

const tau = 2 * Math.PI
const clamp = (t: number) => Math.min(1, Math.max(0, t))
type Brush = CanvasRenderingContext2D

function glow(ctx: Brush, radius: number, tone: string) {
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius)
  gradient.addColorStop(0, '#fffefa')
  gradient.addColorStop(.16, tone + 'ea')
  gradient.addColorStop(.48, tone + '65')
  gradient.addColorStop(1, tone + '00')
  ctx.fillStyle = gradient
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2)
}

// The planet uses a soft atmospheric pulse without the radial sparks.
function flare(ctx: Brush, time: number, size: number, { rays, tone }: Accent) {
  if (time < 0 || time >= 1) return
  const strength = Math.sin(Math.PI * Math.sqrt(time))
  const radius = size * (.26 + .54 * strength)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = strength * .87
  glow(ctx, radius, tone)
  if (!rays) {
    ctx.restore()
    return
  }
  ctx.rotate(-.25 + time * .58)
  const ray = ctx.createLinearGradient(0, 0, radius, 0)
  ray.addColorStop(0, 'white')
  ray.addColorStop(.5, tone + 'dd')
  ray.addColorStop(1, tone + '00')
  for (let i = 0; i < rays; i++) {
    ctx.rotate(tau / rays)
    const width = radius * (rays < 7 ? .15 : .095)
    ctx.fillStyle = ray
    ctx.beginPath()
    ctx.moveTo(0, -width)
    ctx.lineTo(radius * (i % 2 ? .78 : 1.14), 0)
    ctx.lineTo(0, width)
    ctx.fill()
    ctx.fillStyle = '#fff4c9'
    const offset = size * (.26 + (.36 + .09 * (i % 3)) * (1 - (1 - time) ** 3))
    ctx.fillRect(offset, -size * .009, size * .05, size * .018)
  }
  ctx.restore()
}

function trail(ctx: Brush, item: Trail, ms: number, w: number, h: number) {
  const age = ms - item.start
  if (age < 0 || age > 1300) return
  const points = item.cells.map(({ column, row }) => ({ x: (column + .5) * w, y: (row + .5) * h }))
  const size = Math.min(w, h)
  const flight = (points.length - 1) * 126
  const travel = clamp(age / flight) * (points.length - 1)
  const segment = Math.min(points.length - 2, Math.floor(travel))
  const from = points[segment]
  const to = points[segment + 1]
  const t = travel - segment
  const x = from.x + (to.x - from.x) * t
  const y = from.y + (to.y - from.y) * t
  ctx.save()
  ctx.globalAlpha = clamp(1 - (age - flight) / 370)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.shadowBlur = size * .12
  ctx.shadowColor = item.tone
  ctx.beginPath()
  ctx.moveTo(points[0].x, points[0].y)
  for (let i = 1; i <= segment; i++) ctx.lineTo(points[i].x, points[i].y)
  ctx.lineTo(x, y)
  ctx.lineWidth = size * .047
  ctx.strokeStyle = item.tone
  ctx.stroke()
  ctx.lineWidth = size * .017
  ctx.strokeStyle = 'white'
  ctx.stroke()
  ctx.translate(x, y)
  glow(ctx, size * .22, item.tone)
  ctx.restore()
  points.forEach((point, i) => {
    ctx.save()
    ctx.translate(point.x, point.y)
    flare(ctx, (age - i * 126) / 690, size, item)
    ctx.restore()
  })
  // Follow the streak, then lift the actual line award away from the final gem.
  ctx.save()
  const lift = clamp((age - flight) / 690)
  ctx.globalAlpha = clamp(age / 90) * (1 - lift ** 2)
  const range = size * .4
  ctx.translate(x, Math.max(range, y - size * (.19 + .27 * lift)))
  ctx.rotate(Math.atan((to.y - from.y) / (to.x - from.x)) * .24 * (1 - lift))
  ctx.font = '900 ' + (size * .245) + 'px Arial, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = size * .045
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#2e0d34'
  ctx.shadowBlur = size * .07
  ctx.shadowColor = item.tone
  ctx.strokeText(item.value.toFixed(2), 0, 0)
  ctx.fillStyle = '#fffbe5'
  ctx.fillText(item.value.toFixed(2), 0, 0)
  ctx.restore()
}

export function drawAward(ctx: Brush, sequence: Sequence, elapsed: number, w: number, h: number) {
  for (const item of sequence.trails) trail(ctx, item, elapsed / sequence.rate, w, h)
}

export function drawExpansion(ctx: Brush, origin: Point, progress: number, w: number, h: number) {
  const x = (origin.column + .5) * w
  const y = (origin.row + .5) * h
  const size = Math.min(w, h)
  ctx.save()
  ctx.translate(x, y)
  flare(ctx, progress / .6, size * 1.16, accents.wild)
  for (let row = 0; row < 3; row++) {
    if (row === origin.row) continue
    const distance = row - origin.row
    const start = .18 + Math.abs(distance) * .075
    const u = clamp((progress - start) / .39)
    if (!u) continue
    ctx.save()
    ctx.translate(0, distance * h * (1 - (1 - u) ** 3))
    flare(ctx, (progress - start) / .62, size * .86, { tone: '#ffc956', rays: 8 })
    ctx.restore()
  }
  ctx.restore()
}
