import type { Position } from '../contracts.js'
import type { CipherController } from '../useCipherProtocol.js'
import { SymbolSprite as Sprite } from '../SymbolSprite.js'
import { EFFECT_ATLASES, type EffectId } from './atlasRegistry.js'
import { eventPresentationPlan } from './eventPresentation.js'
import { FrameSprite } from './FrameSprite.js'
import { cabinetBay, cabinetBayPoint, cabinetCell, cabinetColumn, cabinetPoint, type CabinetGeometry } from './cabinetGeometry.js'

function Raster({ effect, x, y, width, height = width, delayMs = 0, durationMs, flipX = false }: { effect: EffectId; x: number; y: number; width: number; height?: number; delayMs?: number; durationMs?: number; flipX?: boolean }) {
  return <foreignObject x={x - width / 2} y={y - height / 2} width={width} height={height}>
    <FrameSprite effect={effect} delayMs={delayMs} durationMs={durationMs} style={flipX ? { transform: 'scaleX(-1)' } : undefined} />
  </foreignObject>
}
export function CipherEventEffects({ c, geometry }: { c: CipherController; geometry: CabinetGeometry }) {
  const e = c.frame?.event
  if (!e || c.reducedMotion) return null
  const sx = geometry.width / 500, sy = geometry.height / 500
  const cellPoint = (cell: Position) => cabinetPoint(cell, geometry)
  const cell = cabinetCell({ reel: 0, row: 0 }, geometry)
  const symbolSize = Math.min(cell.width, cell.height) * .9
  const iconBox = { x: -symbolSize / 2, y: -symbolSize / 2, width: symbolSize, height: symbolSize }
  const iconStyle = { width: symbolSize, height: symbolSize }
  const bay = cabinetBay(e.reel ?? 0, geometry)
  const source = e.reel == null ? null : cabinetBayPoint(e.reel, geometry)
  const nextEvent = c.outcome?.events.find(event => event.sequence === e.sequence + 1)
  const plan = c.frame?.plan ?? eventPresentationPlan(e, EFFECT_ATLASES, { nextEvent })
  const isCollectionFlight = e.type === 'intel-collected' || e.type === 'chip-upgraded'
  const flights = e.type === 'intel-collected' && plan.initialChargeKnown ? plan.intelFlights : e.positions.map(position => ({ position, paperIndex: 0, launchMs: plan.collectionPulseMs, arrivalMs: plan.collectionPulseMs + plan.motionMs }))
  const winDelay = (cell: Position) => plan.win?.wayGroups.find(group => group.positions.some(position => position.reel === cell.reel && position.row === cell.row))?.atMs ?? 0
  return <svg className={`cp-effects cp-effects--${e.type}`} viewBox={`0 0 ${geometry.width} ${geometry.height}`} preserveAspectRatio="none" visibility={geometry.ready ? 'visible' : 'hidden'} aria-hidden="true" key={`${e.sequence}:${e.type}`}>
    <defs><clipPath id="cp-drop-window"><rect {...geometry.reelWindow} /></clipPath></defs>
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
      <Raster effect="drone-actor" x={source.x} y={source.y} width={bay.width} height={bay.height} durationMs={plan.durationMs} />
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
      {e.gadget === 'EMP' && <><Raster effect="emp-sparks" x={source.x} y={source.y} width={bay.width} height={bay.height} /><Raster effect={e.elite ? 'emp-squiggles-elite' : 'emp-squiggles'} x={source.x} y={source.y} width={bay.width} height={bay.height} /></>}
      {e.gadget === 'LASER' && <Raster effect="laser-zap" x={source.x} y={source.y} width={bay.width} height={bay.height} />}
    </>}
    {e.gadget === 'EMP' && e.type === 'wilds-added' && plan.columns.map(reel => {
      const column = cabinetColumn(reel, geometry), x = column.x + column.width / 2, y = column.y + column.height / 2
      return <g key={`emp:${reel}`}><Raster effect="emp-strike" x={x} y={y} width={column.width} height={column.height} /><Raster effect="emp-loop" x={x} y={y} width={column.width} height={column.height} durationMs={plan.durationMs} /></g>
    })}
    {e.type === 'symbols-removed' && e.positions.map((cell, i) => { const p = cellPoint(cell); return <Raster key={`laser:${i}`} effect="laser-removal" x={p.x} y={p.y} width={symbolSize * 1.25} delayMs={plan.effectStartMs} /> })}
    {e.type === 'ways-expanded' && e.positions.map((cell, i) => { const p = cellPoint(cell); return <Raster key={`hack:${i}`} effect="hacker-split" x={p.x} y={p.y} width={symbolSize * 1.2} /> })}
    {e.type === 'win-evaluated' && !!e.amountCents && <>
      {e.positions.map((cell, i) => { const p = cellPoint(cell), box = cabinetCell(cell, geometry); return <Raster key={`win:${i}`} effect="win-cell" x={p.x} y={p.y} width={box.width} height={box.height} delayMs={winDelay(cell)} /> })}
      {e.positions.filter(cell => e.afterBoard[cell.reel][cell.row] === 'WILD').map((cell, i) => { const p = cellPoint(cell); return <g key={`wild-win:${i}`}><Raster effect="wild-explosion" x={p.x} y={p.y} width={symbolSize * 1.5} delayMs={winDelay(cell)} /><Raster effect="wild-burst" x={p.x} y={p.y} width={symbolSize * 1.5} delayMs={winDelay(cell)} /></g> })}
      {e.positions.filter(cell => e.afterBoard[cell.reel][cell.row] === 'CHARGE').map((cell, i) => { const p = cellPoint(cell); return <Raster key={`bomb-win:${i}`} effect="bomb-smoke" x={p.x} y={p.y} width={symbolSize * 1.4} delayMs={winDelay(cell)} /> })}
      {plan.columns.filter(reel => e.positions.filter(position => position.reel === reel).length === 4).map(reel => {
        const column = cabinetColumn(reel, geometry)
        return <Raster key={`win-column:${reel}`} effect="win-column" x={column.x + column.width / 2} y={column.y + column.height / 2} width={column.width} height={column.height} />
      })}
    </>}
  </svg>
}
