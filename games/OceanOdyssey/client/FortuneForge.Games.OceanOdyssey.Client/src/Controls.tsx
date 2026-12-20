import { useEffect, useRef, useState, type ReactNode } from 'react'
import { art } from './art.js'
import { lineGroups, lineLabel, symbolNames, type Rules } from './contract.js'
import { LinePath } from './Reels.js'
import { money } from './useRound.js'

const icons = {
  spin: 'M6 10a10 10 0 0 1 17.5-3L27 3v11H16l4-4A6 6 0 0 0 10 12ZM26 22a10 10 0 0 1-17.5 3L5 29V18h11l-4 4A6 6 0 0 0 22 20Z',
  fast: 'M17 2H26L19 13H26L10 31L14 19H6Z',
  auto: 'M7 10a11 11 0 0 1 17-2l3-3v9h-9l3.4-3.4a7 7 0 0 0-11.2 1.6ZM25 22a11 11 0 0 1-17 2l-3 3v-9h9l-3.4 3.4a7 7 0 0 0 11.2-1.6ZM14 12v8l6-4Z',
  stop: 'M8 8H24V24H8Z',
  plus: 'M14 5H18V14H27V18H18V27H14V18H5V14H14Z',
  minus: 'M5 14H27V18H5Z',
  expand: 'M4 4H14V7H7V14H4ZM28 4V14H25V7H18V4ZM28 28H18V25H25V18H28ZM4 28V18H7V25H14V28Z',
  shrink: 'M14 14H4V11H11V4H14ZM18 14V4H21V11H28V14ZM18 18H28V21H21V28H18ZM14 18V28H11V21H4V18Z',
  info: 'M16 4a2.7 2.7 0 1 1 0 5.4A2.7 2.7 0 0 1 16 4ZM11 13H18.5V25H21V28H11V25H14V16H11Z',
  close: 'M7 4L16 13L25 4L28 7L19 16L28 25L25 28L16 19L7 28L4 25L13 16L4 7Z',
}

export function Dial({ icon, label, action, disabled, pressed, text, className = '' }: {
  icon: keyof typeof icons; label: string; action: () => void; disabled?: boolean; pressed?: boolean
  text?: ReactNode; className?: string
}) {
  return <button type="button" className={'pf-dial ' + className} disabled={disabled}
    title={label} aria-label={label} aria-pressed={pressed} onClick={action}>
    {text ?? <svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d={icons[icon]} /></svg>}
  </button>
}

function Overlay({ close, children, title }: { close: () => void; children: ReactNode; title: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const popup = dialog.current!
    popup.showModal()
    return () => popup.close()
  }, [])
  return <dialog ref={dialog} className="pf-overlay" onCancel={close} aria-label={title}>
    <Dial icon="close" label="Close" action={close} />
    <h2>{title}</h2>
    {children}
  </dialog>
}

export function AutoPlay({ close, start, balance, bet }: {
  close: () => void; start: (count: number) => void; balance: number; bet: number
}) {
  const [count, select] = useState(10)
  return <Overlay close={close} title="Autoplay">
    <p>Each spin costs {money(bet)}. Stop anytime with the center button.</p>
    <div className="pf-counts">{[10, 25, 50, 100].map(n =>
      <button key={n} aria-pressed={count === n} onClick={() => select(n)}>{n}</button>)}</div>
    <p>Total wager for {count} spins <b>{money(bet * count)}</b></p>
    <p>Play stops when you leave the game or the balance is below your bet.</p>
    <button className="pf-confirm" disabled={balance < bet} onClick={() => start(count)}>Start {count} spins</button>
  </Overlay>
}

export function Guide({ rules, bet, close }: { rules: Rules; bet: number; close: () => void }) {
  const [lines, setLines] = useState(false)
  return <Overlay close={close} title="Prismfall">
    <div className="pf-tabs">
      <button aria-pressed={!lines} onClick={() => setLines(false)}>Paytable</button>
      <button aria-pressed={lines} onClick={() => setLines(true)}>How to play</button>
    </div>
    {lines ? <>
      {rules.symbolPercents
        ? <p>All {rules.lines.length} paths are active. Match 3 needs at least three consecutive symbols from either end.
          A fourth or fifth adds no extra pay on that path. Match 5 requires all five.
          Select a multiplier above the reels to see its path.</p>
        : <p>Match three or more symbols from either end on any of the ten lines.</p>}
      {lineGroups(rules).map(([count, indices]) => <div key={count} className="pf-line-group" data-lines={rules.lines.length}>
        {!!count && <b>Match {count}</b>}
        <div className="pf-lines">{indices.map(i => <div key={i}>
          <LinePath miniature rows={rules.lines[i]} />{count ? lineLabel(rules, i) : i + 1}
        </div>)}</div>
      </div>)}
      <p>Each path pays its highest win once per spin. Ties go to the left.
        Line wins and respin wins add together.</p>
      <p>Use + and − to change your total bet. Press Space or the green button to spin.
        Lightning speeds up the reels. Autoplay places a fixed number of bets.</p>
      <p>Return to player <b>{(rules.rtp * 100).toFixed(2)}%</b> · Hit rate <b>{(rules.hitRate * 100).toFixed(2)}%</b>
        {' '}· Maximum win <b>{rules.maximumWin}×</b></p>
    </> : <>
      <table><thead><tr><th>Symbol</th>{rules.symbolPercents
        ? <><th>% of bet</th><th>At {money(bet)}</th></>
        : <><th>3</th><th>4</th><th>5</th></>}</tr></thead>
        <tbody>{[...rules.symbols].reverse().map(id => id !== rules.wild &&
          <tr key={id}><th><img className={'pf-' + id} src={art[id]} alt="" />{symbolNames[id]}</th>
            {rules.symbolPercents
              ? <><td>{rules.symbolPercents[id]}%</td><td>{money(bet * rules.symbolPercents[id] / 100)}</td></>
              : rules.pays[id].map((pay, i) => <td key={i}>{pay / 10}×</td>)}</tr>)}</tbody>
      </table>
      {rules.symbolPercents
        ? <p>Multiply the symbol amount by the winning path’s multiplier.
          {' '}On the {lineLabel(rules, 0)} path, a Sun win pays{' '}
          <b>{money(bet * rules.symbolPercents.crown * rules.lineMultipliersTenths[0] / 1000)}</b>.</p>
        : <p>Each amount multiplies the total bet.</p>}
    </>}
    <p className="pf-wild-note"><img src={art.wild} alt="Wild" />A star on reels 2–4 expands to fill its reel
      and stands for any symbol. It stays locked for a respin at no extra cost. Each new star adds another
      respin, up to three.</p>
  </Overlay>
}
