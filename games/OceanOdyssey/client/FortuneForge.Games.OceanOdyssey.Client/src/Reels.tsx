import { memo, useEffect, useState, type CSSProperties } from 'react'
import { PlanetClouds } from './PlanetClouds.js'
import { art, opening } from './art.js'
import { ReelLights, StarBeam } from './ReelLights.js'
import { expansionTime, type Sequence } from './effects.js'
import { lineGroups, lineLabel, symbolNames, type Gem, type Rules, type Step, type Win } from './contract.js'

export type Phase = 'ready' | 'lift' | 'rolling' | 'landing' | 'expand' | 'award' | 'show'
export type Frame = { phase: Phase; step?: Step; held: number[]; fast?: boolean; sequence?: Sequence }
export const initialFrame: Frame = { phase: 'ready', held: [] }
export const liftTime = (fast: boolean) => fast ? 120 : 260
export const stopDelay = (fast: boolean) => fast ? 48 : 138
export const landingTime = (fast: boolean) => fast ? 160 : 320

const SymbolImage = memo(function SymbolImage({ id, index }: { id: Gem; index: number }) {
  return <div className={'pf-stone pf-' + id} style={{ '--pf-seed': (index * 7) % 15 } as CSSProperties}>
    <img src={art[id]} alt={symbolNames[id]} draggable={false} />
    {id === 'orange' ? <PlanetClouds /> : id !== 'crown' && id !== 'seven' && <i className="pf-glint" />}
  </div>
})

export const Sparks = memo(function Sparks({ count = 12 }: { count?: number }) {
  return <div className="pf-sparks" aria-hidden="true">
    {Array.from({ length: count }, (_, i) => <i key={i} style={{
      '--pf-angle': (i * 360 / count) + 'deg',
      '--pf-distance': (42 + (i * 17) % 24) + '%',
      '--pf-offset': ((i * 23) % 160) + 'ms',
    } as CSSProperties} />)}
  </div>
})

function Reel({ column, index, frame, win, rules }: {
  column: Gem[]; index: number; frame: Frame; win?: Win; rules?: Rules
}) {
  const { phase, step, held, fast = false } = frame
  const locked = held.includes(index)
  const rolling = !locked && (phase === 'rolling' || phase === 'landing')
  const landing = !locked && phase === 'landing'
  const expanding = step?.expanded.includes(index) && (phase === 'expand' || phase === 'show' || phase === 'award' || phase === 'lift')
  const wildRow = column.indexOf('wild')
  const selected = win && (win.direction === 'left' ? index < win.count : index >= 5 - win.count)
    ? rules?.lines[win.line][index] : undefined
  const delay = (index - held.filter(i => i < index).length) * stopDelay(fast)
  const style = {
    '--pf-delay': delay + 'ms', '--pf-stop': landingTime(fast) + 'ms',
    '--pf-lift': liftTime(fast) + 'ms', '--pf-expand': expansionTime(fast) + 'ms',
    '--pf-focus': (wildRow + .5) * 100 / 3 + '%',
  } as CSSProperties
  const classes = ['pf-reel', locked && 'is-held', expanding && 'is-expanded',
    rolling && 'is-moving', landing && 'is-stopping', phase === 'lift' && 'is-lifting'].filter(Boolean).join(' ')
  return <div className={classes} style={style}>
    {(locked || expanding) && <StarBeam />}
    {rolling && <div className="pf-motion" aria-hidden="true">
      <div>{[...opening[index], ...opening[index]].map((id, i) =>
        <img key={i} className={'pf-' + id} src={art[id]} alt="" />)}</div>
    </div>}
    <div className="pf-window">
      {column.map((id, row) => {
        const sequence = frame.sequence
        const hit = sequence?.trails.find(trail =>
          trail.cells.some(cell => cell.column === index && cell.row === row))
        const position = hit?.cells.findIndex(cell => cell.column === index) ?? 0
        const hitStyle = hit && sequence ? {
          '--pf-hit': (hit.start + position * 126) * sequence.rate + 'ms',
          '--pf-tone': hit.tone,
        } as CSSProperties : undefined
        const state = hit ? ' is-hit' : sequence ? ' is-dim' : selected === row ? ' is-win' : win ? ' is-dim' : ''
        return <div key={row} className={'pf-cell' + state} style={hitStyle}>
          {expanding && id !== 'wild' ? <>
            {phase === 'expand' && <div className="pf-replaced"><SymbolImage id={id} index={index * 3 + row} /></div>}
            <div className="pf-split" style={{
              '--pf-origin': (wildRow - row) * 100 + '%',
              '--pf-arrival': (.18 + Math.abs(wildRow - row) * .075) * expansionTime(fast) + 'ms',
            } as CSSProperties}>
              <SymbolImage id="wild" index={index * 3 + row} />
            </div>
          </> : <SymbolImage id={locked ? 'wild' : id} index={index * 3 + row} />}
        </div>
      })}
    </div>
  </div>
}

export function LinePath({ rows, miniature = false }: { rows: number[]; miniature?: boolean }) {
  const points = rows.map((row, i) => (i * 100 + 50) + ',' + (50 + 100 * row))
  return <svg className="pf-path" viewBox="0 0 500 300" preserveAspectRatio="none" aria-hidden="true">
    {miniature && Array.from({ length: 15 }, (_, i) =>
      <circle key={i} cx={i % 5 * 100 + 50} cy={Math.floor(i / 5) * 100 + 50} r="18" fill="#e9c3ff55" />)}
    <polyline fill="none" strokeLinecap="round" strokeLinejoin="round"
      points={['0,' + (50 + 100 * rows[0]), ...points, '500,' + (50 + 100 * rows[4])].join(' ')} />
  </svg>
}

function Paylines({ rules, wins, line, show }: {
  rules: Rules; wins?: Win[]; line?: number; show: (index?: number) => void
}) {
  return <div className="pf-paylines" data-lines={rules.lines.length} role="group" aria-label="Paylines">
    {lineGroups(rules).map(([count, indices]) =>
      <div className="pf-match" role="group" aria-label={count ? 'Match ' + count : 'Saved lines'} key={count}>
        {!!count && <span>Match {count}</span>}
        <div>{indices.map(i => {
          const paid = wins?.some(win => win.line === i)
          const value = count ? lineLabel(rules, i) : i + 1
          const label = 'Payline ' + (i + 1) + (count ? ' · Match ' + count + ' · ' + value : '')
          return <button key={i} type="button" aria-label={label} title={label} className={line === i ? 'is-lit' : ''}
            onFocus={() => show(i)} onBlur={() => show()}
            onPointerEnter={e => { if (e.pointerType === 'mouse') show(i) }} onPointerLeave={() => show()}
            onClick={() => show(i)}>
            {paid ? <strong>{value}</strong> : value}
          </button>
        })}</div>
      </div>)}
  </div>
}

export function usePayline(frame: Frame) {
  const [position, setPosition] = useState(0)
  const wins = frame.phase === 'show' ? frame.step?.wins : undefined
  useEffect(() => {
    setPosition(0)
    if (!wins || wins.length < 2) return
    const timer = setInterval(() => setPosition(i => (i + 1) % wins.length), 1400)
    return () => clearInterval(timer)
  }, [wins])
  return wins?.[position] ?? wins?.[0]
}

export function Reels({ frame, rules, win }: { frame: Frame; rules?: Rules; win?: Win }) {
  const [preview, show] = useState<number>()
  useEffect(() => {
    if (preview === undefined) return
    const timer = setTimeout(() => show(undefined), 2500)
    return () => clearTimeout(timer)
  }, [preview])
  useEffect(() => show(undefined), [frame])
  const line = (frame.phase === 'ready' || frame.phase === 'show' ? preview : undefined) ?? win?.line
  return <section className="pf-board" aria-label="Five reels">
    {rules && <Paylines rules={rules} line={line} show={show}
      wins={frame.phase === 'show' || frame.phase === 'award' ? frame.step?.wins : undefined} />}
    <div className="pf-reels">
      {(frame.step?.grid ?? opening).map((column, index) =>
        <Reel key={index} column={column} index={index} frame={frame}
          rules={rules} win={preview === undefined ? win : undefined} />)}
      {(frame.phase === 'expand' || frame.phase === 'award') && <ReelLights frame={frame} />}
      {rules && line !== undefined && rules.lines[line] && <LinePath key={line} rows={rules.lines[line]} />}
    </div>
  </section>
}
