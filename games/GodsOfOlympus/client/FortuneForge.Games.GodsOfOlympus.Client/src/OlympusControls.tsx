import { formatOlympusCents } from './OlympusWinPresentation'
import './olympusControls.css'

type OlympusControlsProps = {
  balanceCents: number
  wagerPoints: number
  wagerIndex: number
  wagerOptions: readonly number[]
  freeSpins: number
  disabled: boolean
  wagerLocked: boolean
  busy: boolean
  stopRequested: boolean
  auto: boolean
  onSpin: () => void
  onSelectWager: (index: number) => void
  onAutoChange: (active: boolean) => void
  onControlSound: () => void
  onHelp: () => void
  onSettings: () => void
}

/** Package-owned controls. Stop reveals the admitted round; it never submits another wager. */
export function OlympusControls(props: OlympusControlsProps) {
  const locked = props.disabled || props.busy || props.wagerLocked
  const changeBet = (index: number) => {
    if (locked || index < 0 || index >= props.wagerOptions.length || index === props.wagerIndex) return
    props.onAutoChange(false)
    props.onControlSound()
    props.onSelectWager(index)
  }
  return <section className="olympus-controls" aria-label="Bet and spin controls">
    <div className="olympus-controls__balance"><small>Balance</small><output>{formatOlympusCents(props.balanceCents)}</output></div>
    <div className="olympus-controls__wager">
      <label htmlFor="olympus-wager">{props.freeSpins ? 'LOCKED BET' : 'TOTAL BET'}</label>
      {props.wagerLocked ? <output id="olympus-wager">{formatOlympusCents(props.wagerPoints * 25)}</output>
        : <select id="olympus-wager" aria-label="Bet amount" value={props.wagerIndex} disabled={locked}
          onChange={event => changeBet(Number(event.currentTarget.value))}>
          {props.wagerOptions.map((points, index) => <option key={points} value={index}>{formatOlympusCents(points * 25)}</option>)}
        </select>}
      <small>{props.freeSpins ? `${props.freeSpins} FREE SPINS` : 'SPACE TO SPIN'}</small>
      <div className="olympus-controls__bet-steps">
        <button type="button" className="olympus-controls__step" aria-label="Decrease bet"
          disabled={locked || props.wagerIndex === 0} onClick={() => changeBet(props.wagerIndex - 1)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
        </button>
        <button type="button" className="olympus-controls__step" aria-label="Increase bet"
          disabled={locked || props.wagerIndex === props.wagerOptions.length - 1} onClick={() => changeBet(props.wagerIndex + 1)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
        </button>
      </div>
    </div>
    <button type="button" className="olympus-controls__spin" data-running={props.busy || undefined}
          data-stopping={props.stopRequested || undefined} data-slot-keyboard-controls="cabinet"
          aria-label={props.busy ? props.stopRequested ? 'Revealing the result' : 'Stop the spin' : 'Spin the reels'}
          disabled={props.busy ? props.stopRequested : props.disabled} onClick={props.onSpin}>
          <svg className="olympus-controls__spin-icon" viewBox="0 0 100 100" aria-hidden="true">
            {props.busy ? <rect x="33" y="33" width="34" height="34" rx="4" /> : <>
              <g fill="none" stroke="currentColor" strokeWidth="9" strokeLinejoin="miter">
                <path d="M83 37A35 35 0 0 0 22 23L12 34M12 13v22h22" />
                <path d="M17 63a35 35 0 0 0 61 14l10-11M88 87V65H66" />
              </g>
            </>}
          </svg>
          <span className="olympus-controls__spin-label" aria-hidden="true">{props.busy ? 'STOP' : 'SPIN'}</span>
          <span className="olympus-game__accessible">{props.busy ? 'Reveal the settled result sooner' : 'Spin'}</span>
        </button>
    <div className="olympus-controls__utilities">
      <button type="button" className="olympus-controls__auto" aria-label={props.auto ? 'Stop autospin' : 'Start autospin'}
        aria-pressed={props.auto} disabled={!props.auto && props.disabled}
        onClick={() => { props.onControlSound(); props.onAutoChange(!props.auto) }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 5 7 7-7 7M12 5l7 7-7 7" /></svg>
        {props.auto ? 'STOP AUTO' : 'AUTOPLAY'}
      </button>
      <div className="olympus-controls__tools">
        <button type="button" className="olympus-controls__tool" aria-label="How to win" onClick={props.onHelp}>
          <span aria-hidden="true">?</span><span className="olympus-game__accessible">How to win</span>
        </button>
        <button type="button" className="olympus-controls__tool" aria-label="Sound" onClick={props.onSettings}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Zm12-1c3 2 3 6 0 8m3-11c5 4 5 10 0 14" /></svg>
          <span className="olympus-game__accessible">Sound</span>
        </button>
      </div>
    </div>
  </section>
}
