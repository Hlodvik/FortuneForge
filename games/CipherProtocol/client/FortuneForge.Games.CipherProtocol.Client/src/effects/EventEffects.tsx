import { useLayoutEffect, useRef, useState } from 'react'
import type { Position } from '../contracts.js'
import type { CipherController } from '../useCipherProtocol.js'
import { SymbolSprite as Sprite } from '../SymbolSprite.js'
import { EFFECT_ATLASES, type EffectId } from './atlasRegistry.js'
import { eventPresentationPlan } from './eventPresentation.js'
import { FrameSprite } from './FrameSprite.js'
import { CABINET_CELL, CABINET_REEL_WINDOW, CABINET_VIEWBOX_SIZE, cabinetBayPoint, cabinetPoint } from './cabinetGeometry.js'

function Raster({ effect, x, y, width, height = width, delayMs = 0, durationMs, flipX = false }: { effect: EffectId; x: number; y: number; width: number; height?: number; delayMs?: number; durationMs?: number; flipX?: boolean }) {
  return <foreignObject x={x - width / 2} y={y - height / 2} width={width} height={height}>
    <FrameSprite effect={effect} delayMs={delayMs} durationMs={durationMs} style={flipX ? { transform: 'scaleX(-1)' } : undefined} />
  </foreignObject>
}
export function CipherEventEffects({ c }: { c: CipherController }) {
  const e = c.frame?.event
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ width: 500, height: 500 })
  useLayoutEffect(() => {
    const element = svg.current
    if (!element) return
    const measure = () => { const box = element.getBoundingClientRect(); if (box.width && box.height) setSize({ width: box.width, height: box.height }) }
    measure(); const observer = new ResizeObserver(measure); observer.observe(element)
    return () => observer.disconnect()
  }, [e?.sequence, e?.type, c.reducedMotion])
  if (!e || c.reducedMotion) return null
  const sx = size.width / CABINET_VIEWBOX_SIZE, sy = size.height / CABINET_VIEWBOX_SIZE
  const cellPoint = (cell: Position) => { const p = cabinetPoint(cell); return { x: p.x * sx, y: p.y * sy } }
  const symbolSize = Math.min(CABINET_CELL.width * sx, CABINET_CELL.height * sy) * .9
  const iconBox = { x: -symbolSize / 2, y: -symbolSize / 2, width: symbolSize, height: symbolSize }
  const iconStyle = { width: symbolSize, height: symbolSize }
  const bay = e.reel == null ? null : cabinetBayPoint(e.reel)
  const source = bay ? { x: bay.x * sx, y: bay.y * sy } : null
  const nextEvent = c.outcome?.events.find(event => event.sequence === e.sequence + 1)
  const plan = c.frame?.plan ?? eventPresentationPlan(e, EFFECT_ATLASES, { nextEvent })
  const isCollectionFlight = e.type === 'intel-collected' || e.type === 'chip-upgraded'
  const flights = e.type === 'intel-collected' && plan.initialChargeKnown ? plan.intelFlights : e.positions.map(position => ({ position, paperIndex: 0, launchMs: plan.collectionPulseMs, arrivalMs: plan.collectionPulseMs + plan.motionMs }))
  const winDelay = (cell: Position) => plan.win?.wayGroups.find(group => group.positions.some(position => position.reel === cell.reel && position.row === cell.row))?.atMs ?? 0
  return <svg ref={svg} className={`cp-effects cp-effects--${e.type}`} viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true" key={`${e.sequence}:${e.type}`}>
    <defs><clipPath id="cp-drop-window"><rect x={CABINET_REEL_WINDOW.x * sx} y={CABINET_REEL_WINDOW.y * sy} width={CABINET_REEL_WINDOW.width * sx} height={CABINET_REEL_WINDOW.height * sy} /></clipPath></defs>
    {e.type === 'symbols-dropped' && !c.frame?.committed && <g clipPath="url(#cp-drop-window)">
      {e.drops.filter(drop => drop.fromRow !== drop.toRow).map((drop, i) => {
        const from = cellPoint({ reel: drop.reel, row: drop.fromRow }), to = cellPoint({ reel: drop.reel, row: drop.toRow })
        return <g key={`drop:${i}`} data-drop-source={`${drop.reel}:${drop.fromRow}`} data-drop-target={`${drop.reel}:${drop.toRow}`}><foreignObject {...iconBox}><div className="cp-drop-symbol" style={iconStyle}><Sprite symbol={drop.symbol} /></div></foreignObject><animateMotion dur={`${plan.motionMs / 1_000}s`} path={`M ${from.x} ${from.y} L ${to.x} ${to.y}`} fill="freeze" /></g>
      })}
      {e.refillPositions.map((cell, i) => {
        const from = cellPoint({ reel: cell.reel, row: -1 }), to = cellPoint(cell)
        return <g key={`refill:${i}`} data-refill-target={`${cell.reel}:${cell.row}`}><foreignObject {...iconBox}><div className="cp-drop-symbol" style={iconStyle}><Sprite symbol={e.afterBoard[cell.reel][cell.row]} /></div></foreignObject><animateMotion dur={`${plan.motionMs / 1_000}s`} path={`M ${from.x} ${from.y} L ${to.x} ${to.y}`} fill="freeze" /></g>
      })}
    </g>}
    {e.type === 'chip-upgraded' && e.positions.map((cell, i) => {
      const p = cellPoint(cell)
      return <g key={`chip-pulse:${i}`}><Raster effect="chip-flip" x={p.x} y={p.y} width={symbolSize} /><Raster effect="chip-upgrade" x={p.x} y={p.y} width={symbolSize * 1.5} /><Raster effect="coin-particles" x={p.x} y={p.y} width={symbolSize * 1.6} /><Raster effect="coin-orbit" x={p.x} y={p.y} width={symbolSize * 1.35} /></g>
    })}
    {isCollectionFlight && source && flights.map((flight, i) => {
      const from = cellPoint(flight.position), to = source
      const path = `M ${from.x},${from.y} Q ${(from.x + to.x) / 2 + (i % 2 ? 35 : -35) * sx},${(from.y + to.y) / 2 - 40 * sy} ${to.x},${to.y}`
      return <g key={`collect:${i}`} data-paper-index={flight.paperIndex} data-source-reel={flight.position.reel} data-source-row={flight.position.row} opacity="0"><set attributeName="opacity" to="1" begin={`${flight.launchMs / 1_000}s`} fill="freeze" /><set attributeName="opacity" to="0" begin={`${flight.arrivalMs / 1_000}s`} fill="freeze" /><foreignObject {...iconBox}><div className="cp-drop-symbol" style={iconStyle}><Sprite symbol={e.type === 'chip-upgraded' ? 'CHIP' : 'INTEL'} /></div></foreignObject><animateMotion begin={`${flight.launchMs / 1_000}s`} dur={`${plan.motionMs / 1_000}s`} path={path} fill="freeze" /></g>
    })}
    {e.type === 'specials-collected' && e.positions.filter(cell => e.beforeBoard[cell.reel][cell.row] === 'SCATTER').map((cell, i) => { const p = cellPoint(cell); return <Raster key={`scatter:${i}`} effect="scatter-smoke" x={p.x} y={p.y} width={symbolSize * 1.4} /> })}
    {e.type === 'wilds-added' && e.gadget === 'DRONE' && source && plan.projectileTargets.length > 0 && <>
      <Raster effect="drone-actor" x={source.x} y={source.y} width={92 * sx} height={100 * sy} durationMs={plan.durationMs} />
      {plan.projectileTargets.map(({ position, launchMs, contactMs }, i) => {
        const to = cellPoint(position), path = `M ${source.x} ${source.y} Q ${(source.x + to.x) / 2 + (i % 2 ? 35 : -35) * sx} ${(source.y + to.y) / 2 - 40 * sy} ${to.x} ${to.y}`
        return <g key={`rocket:${i}`} data-target-reel={position.reel} data-target-row={position.row}>
          <g><Raster effect="drone-rocket" x={0} y={0} width={symbolSize * .8} height={symbolSize * .45} delayMs={launchMs} durationMs={plan.motionMs} /><Raster effect="rocket-shine" x={0} y={0} width={symbolSize * .8} height={symbolSize * .45} delayMs={launchMs} durationMs={plan.motionMs} /><animateMotion dur={`${plan.motionMs / 1_000}s`} begin={`${launchMs / 1_000}s`} path={path} rotate="auto" fill="freeze" /></g>
          <Raster effect="drone-impact" x={to.x} y={to.y} width={symbolSize * 1.5} delayMs={contactMs} />
        </g>
      })}
    </>}
    {e.type === 'wilds-copied' && (e.copyEdges ?? []).map((edge, i) => {
      const to = cellPoint(edge.to), from = cellPoint(edge.from)
      const path = `M ${from.x} ${from.y} L ${to.x} ${to.y}`
      return <g key={`copy:${i}`}><foreignObject {...iconBox}><div className="cp-drop-symbol cp-decoy-glyph" style={iconStyle}><Sprite symbol="WILD" /></div></foreignObject><Raster effect="decoy-copy" x={0} y={0} width={symbolSize * 1.15} flipX={edge.to.reel < edge.from.reel} /><animateMotion dur={`${plan.motionMs / 1_000}s`} path={path} fill="freeze" /></g>
    })}
    {e.type === 'wilds-copied' && !(e.copyEdges?.length) && e.positions.map((cell, i) => { const p = cellPoint(cell); return <Raster key={`copy-target:${i}`} effect="decoy-copy" x={p.x} y={p.y} width={symbolSize * 1.15} /> })}
    {e.type === 'gadget-activated' && source && <>
      {e.gadget === 'EMP' && <><Raster effect="emp-sparks" x={source.x} y={source.y} width={92 * sx} height={100 * sy} /><Raster effect={e.elite ? 'emp-squiggles-elite' : 'emp-squiggles'} x={source.x} y={source.y} width={92 * sx} height={100 * sy} /></>}
      {e.gadget === 'LASER' && <Raster effect="laser-zap" x={source.x} y={source.y} width={92 * sx} height={100 * sy} />}
    </>}
    {e.gadget === 'EMP' && e.type === 'wilds-added' && plan.columns.map(reel =>
      <g key={`emp:${reel}`}><Raster effect="emp-strike" x={(reel * 92 + 66) * sx} y={310 * sy} width={92 * sx} height={334 * sy} /><Raster effect="emp-loop" x={(reel * 92 + 66) * sx} y={310 * sy} width={92 * sx} height={334 * sy} durationMs={plan.durationMs} /></g>)}
    {e.type === 'symbols-removed' && e.positions.map((cell, i) => { const p = cellPoint(cell); return <Raster key={`laser:${i}`} effect="laser-removal" x={p.x} y={p.y} width={symbolSize * 1.25} delayMs={plan.effectStartMs} /> })}
    {e.type === 'ways-expanded' && e.positions.map((cell, i) => { const p = cellPoint(cell); return <Raster key={`hack:${i}`} effect="hacker-split" x={p.x} y={p.y} width={symbolSize * 1.2} /> })}
    {e.type === 'win-evaluated' && !!e.amountCents && <>
      {e.positions.map((cell, i) => { const p = cellPoint(cell); return <Raster key={`win:${i}`} effect="win-cell" x={p.x} y={p.y} width={92 * sx} height={84 * sy} delayMs={winDelay(cell)} /> })}
      {e.positions.filter(cell => e.afterBoard[cell.reel][cell.row] === 'WILD').map((cell, i) => { const p = cellPoint(cell); return <g key={`wild-win:${i}`}><Raster effect="wild-explosion" x={p.x} y={p.y} width={symbolSize * 1.5} delayMs={winDelay(cell)} /><Raster effect="wild-burst" x={p.x} y={p.y} width={symbolSize * 1.5} delayMs={winDelay(cell)} /></g> })}
      {e.positions.filter(cell => e.afterBoard[cell.reel][cell.row] === 'CHARGE').map((cell, i) => { const p = cellPoint(cell); return <Raster key={`bomb-win:${i}`} effect="bomb-smoke" x={p.x} y={p.y} width={symbolSize * 1.4} delayMs={winDelay(cell)} /> })}
      {plan.columns.filter(reel => e.positions.filter(position => position.reel === reel).length === 4).map(reel => <Raster key={`win-column:${reel}`} effect="win-column" x={(66 + reel * 92) * sx} y={310 * sy} width={92 * sx} height={334 * sy} />)}
    </>}
  </svg>
}

