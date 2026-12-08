import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { PHARAOHS_ASCENT_VISUALS as art } from './visuals'
import { decodePharaohState } from './pharaoh'
import { decodeTombState, sameTombAction, type TombAction, type TombChoice, type TombPathEntry, type TombRelic, type TombRun } from './tomb'
import { describeTombCharge } from './tombPresentation'
import type { PharaohSlotState } from './types'
import './SealedTombPanel.css'

const currency = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' })
const doorArt = { coin: art.coinDoor, relic: art.relicDoor, key: art.keyDoor } as const
const relicArt = { sun: art.sun, moon: art.eye, serpent: art.wadjet } as const
const relicLabels = { sun: 'Sun', moon: 'Moon', serpent: 'Serpent' } as const
const relicKinds: readonly TombRelic[] = ['sun', 'moon', 'serpent']
const roomKinds = ['coin', 'relic', 'key'] as const
const levels = [6, 5, 4, 3, 2, 1] as const
const choiceName = (choice: Pick<TombChoice, 'kind' | 'relic'>) => choice.kind === 'relic'
  ? `${relicLabels[choice.relic!]} relic` : choice.kind === 'coin' ? 'Golden hoard' : 'Hidden key'
const rewardArt = (room: TombPathEntry) => room.relic ? relicArt[room.relic] : room.kind === 'coin' ? art.coin : art.keyRoom

export type SealedTombPanelProps = Readonly<{
  state: unknown | null
  isSpinning: boolean
  actionPending: boolean
  pendingAction?: TombAction | null
  disabled?: boolean
  error?: string | null
  onAction: (action: TombAction) => Promise<PharaohSlotState | void>
  pointValueInCents: number
  reducedMotion: boolean
  onOpen?: () => void
}>

function PyramidMap({ run, path, explored, blocked, pendingChoice, onChoose }: {
  run: TombRun | null; path: readonly TombPathEntry[]; explored: number
  blocked: boolean; pendingChoice: string | null; onChoose: (id: string) => void
}) {
  const activeLevel = run?.phase === 'explore' ? path.length + 1 : null
  return <div className="sealed-tomb__map">
    <img className="sealed-tomb__pyramid" src={art.pyramid} width={1000} height={645}
      alt={run || explored ? `Pyramid expedition: ${explored} of six levels explored` : 'Hollow sandstone pyramid with six levels of sealed doors'} />
    <div className="sealed-tomb__floors">
      {levels.map((level, index) => {
        const entry = path[level - 1]
        const current = level === activeLevel
        return <div key={level} className="sealed-tomb__floor" data-level={level}
          data-current={current || undefined} data-explored={level <= explored || undefined}
          style={{ '--floor-width': `${28 + 10 * index}%` } as CSSProperties}
          role={current ? 'group' : undefined} aria-label={current ? `Choose a chamber on level ${level}` : undefined}>
          {roomKinds.map(kind => {
            const choice = current ? run?.choices.find(option => option.kind === kind) : undefined
            const reward = entry?.kind === kind ? entry : null
            return <div key={kind} className="sealed-tomb__room" data-kind={kind} data-visited={reward ? true : undefined}>
              <span className="sealed-tomb__aperture" data-open={reward ? true : undefined}>
                {reward && <img src={rewardArt(reward)} alt={`Level ${level}: ${choiceName(reward)}`}
                  className="sealed-tomb__door-discovery" data-latest={level === explored || undefined} />}
                {choice && <img className="sealed-tomb__door-inset" src={doorArt[kind]} alt="" />}
              </span>
              {choice && <button type="button" className="sealed-tomb__door"
                disabled={blocked} data-pending={pendingChoice === choice.id || undefined}
                aria-label={`Open ${choiceName(choice)}`} title={choiceName(choice)} onClick={() => onChoose(choice.id)} />}
            </div>
          })}
        </div>
      })}
    </div>
  </div>
}

export function SealedTombPanel({ state, isSpinning, actionPending, pendingAction = null, disabled = false, error, onAction, pointValueInCents, reducedMotion, onOpen }: SealedTombPanelProps) {
  const tomb = useMemo(() => decodeTombState(state), [state])
  const reelBonusActive = (decodePharaohState(state)?.freeSpinsRemaining ?? 0) > 0
  const heading = useId()
  const mapId = useId()
  const previewDialog = useRef<HTMLDialogElement>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [completedPath, setCompletedPath] = useState<{ id: string; path: readonly TombPathEntry[] } | null>(null)
  const [localPending, setLocalPending] = useState(false)
  const [pendingChoice, setPendingChoice] = useState<string | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)
  const guard = useRef(false)
  const choicesRef = useRef<HTMLDivElement>(null)
  const focusAfterAction = useRef(false)
  const money = (points: number, rewardUnit?: number) => currency.format(points * (rewardUnit ?? pointValueInCents) / 100)
  const run = tomb?.activeRun ?? null
  const result = tomb?.lastRun ?? null
  const pending = tomb?.pendingAction ?? pendingAction
  const blocked = disabled || isSpinning || actionPending || localPending
  const expedition = run !== null || result !== null || pending !== null
  const firstTicket = tomb?.tickets[0]
  const runUnit = run?.rewardPointValueInCents
  const resultUnit = result?.rewardPointValueInCents
  const banked = run?.bankedPoints ?? result?.payoutPoints ?? 0
  const foundRelics = run?.relics ?? result?.relics
  const path = run?.path ?? (completedPath && completedPath.id === result?.id ? completedPath.path : [])
  const previousRoom = path.at(-1)

  useEffect(() => {
    setLocalError(null)
  }, [tomb?.revision])
  useEffect(() => {
    if (focusAfterAction.current && !localPending && !actionPending) {
      choicesRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
      focusAfterAction.current = false
    }
  }, [tomb?.revision, localPending, actionPending])

  async function perform(action: TombAction) {
    if (!tomb || guard.current || blocked) return
    if (pending && !sameTombAction(action, pending)) return
    guard.current = true
    setLocalPending(true)
    setPendingChoice(action.choiceId ?? null)
    setLocalError(null)
    focusAfterAction.current = true
    onOpen?.()
    try {
      const confirmed = await onAction(action)
      const completed = confirmed?.gameFeatureState.tomb.lastRun
      if (run && completed?.id === run.id) {
        const choice = run.choices.find(option => option.id === action.choiceId)
        const lastRoom = action.action === 'open-room' && completed.reason === 'torches' &&
          completed.roomsOpened === run.path.length + 1 && choice
          ? { step: completed.roomsOpened, kind: choice.kind, relic: choice.relic, awardPoints: completed.roomPoints - run.roomPoints }
          : null
        setCompletedPath({ id: completed.id, path: lastRoom ? [...run.path, lastRoom] : run.path })
      }
      if (action.action === 'dismiss') setCompletedPath(null)
    } catch (cause) {
      focusAfterAction.current = false
      setLocalError(cause instanceof Error ? cause.message : 'The chamber could not be opened. Your saved expedition is unchanged.')
    } finally {
      guard.current = false
      setLocalPending(false)
      setPendingChoice(null)
    }
  }
  const submit = (action: TombAction['action'], choiceId?: string) => {
    if (tomb) void perform({ action, expectedRevision: tomb.revision, ...(choiceId === undefined ? {} : { choiceId }) })
  }

  if (!tomb) return <section className="sealed-tomb" aria-label="The Sealed Tomb">
    <p className="sealed-tomb__loading" role="status">{state === null ? 'Unsealing your expedition map…' : 'Your expedition could not be read. Reload the game to restore your saved progress.'}</p>
  </section>

  const { funding } = tomb
  const charge = describeTombCharge(funding, pointValueInCents)
  const fundingLabel = charge ? 'charge' : 'sigils'
  const fundingRule = charge?.chargeRule ?? (funding.chargePerPaidSpin
    ? 'Finish your saved ticket. Each paid spin adds a sigil.'
    : funding.minimumScarabs ? `Land ${funding.minimumScarabs}+ red scarabs anywhere on a paid spin to earn a sigil.`
      : 'Qualifying red scarabs on a paid spin add a sigil.')
  const map = <PyramidMap run={run} path={path} explored={result?.roomsOpened ?? path.length}
    blocked={blocked || pending !== null} pendingChoice={pendingChoice} onChoose={id => submit('open-room', id)} />

  return <section className="sealed-tomb" aria-labelledby={heading} data-expedition-active={expedition || undefined}
    data-reduced-motion={reducedMotion || undefined} data-phase={run?.phase ?? (result ? 'complete' : 'idle')}
    onFocusCapture={onOpen} onPointerDownCapture={onOpen}>
    <header className="sealed-tomb__heading"><h2 id={heading}>The Sealed Tomb</h2></header>
    {(run || result) && <div className="sealed-tomb__bank" aria-live="polite" aria-atomic="true">
      <span>{result ? 'Expedition paid' : 'Secured treasure'}</span>
      <strong>{money(banked, resultUnit ?? runUnit)}</strong>
    </div>}
    {pending && <div className="sealed-tomb__recovery">
      <p>Finish your saved expedition action to continue.</p>
      <button type="button" className="sealed-tomb__entry-button" disabled={blocked} onClick={() => { void perform(pending) }}>
        {blocked && (actionPending || localPending) ? 'Resuming expedition…' : 'Resume saved action'}
      </button>
    </div>}
    {(error || localError) && <p className="sealed-tomb__error" role="alert">{error ?? localError}</p>}
    {!run && !result && <div className="sealed-tomb__entry">
      <div className="sealed-tomb__funding">
        <img src={art.trail} alt="" />
        <div>
          <div aria-live="polite" aria-atomic="true">
            <strong>{funding.sigils} / {funding.requiredSigils} {fundingLabel} to your next ticket</strong>
            {firstTicket && pending === null && <small>{tomb.tickets.length === 1 ? 'Expedition ticket ready' : `${tomb.tickets.length} expedition tickets ready`}{reelBonusActive ? ' after your earned reel spins' : ''}.</small>}
          </div>
          <small>{fundingRule}</small>
        </div>
        <progress aria-label={`Expedition ticket ${fundingLabel}`} max={funding.requiredSigils} value={funding.sigils} />
      </div>
      {firstTicket && pending === null && <>
        <button type="button" className="sealed-tomb__entry-button" disabled={blocked || reelBonusActive} onClick={() => submit('enter')}>
          {reelBonusActive ? 'Finish your earned reel spins first' : 'Enter the Sealed Tomb'}</button>
        <p className="sealed-tomb__funded-stake">{tomb.tickets.length} {tomb.tickets.length === 1 ? 'ticket' : 'tickets'} available · Next expedition stake {money(firstTicket.fundedWagerPoints, firstTicket.rewardPointValueInCents)}</p>
      </>}
    </div>}
    <div className="sealed-tomb__play" data-expedition={run || result ? true : undefined} ref={choicesRef}>
      {!run && !result && <>
        <button type="button" className="sealed-tomb__preview-toggle" aria-haspopup="dialog" aria-controls={mapId}
          onClick={() => { previewDialog.current?.showModal(); setPreviewOpen(true) }}>View pyramid</button>
        <dialog className="sealed-tomb__preview" ref={previewDialog} id={mapId} aria-label="Pyramid preview"
          onClose={() => setPreviewOpen(false)}>
          {previewOpen && map}
          <p className="sealed-tomb__promise"><strong>5×</strong> expedition stake secured on entry</p>
          <form method="dialog"><button type="submit" className="sealed-tomb__entry-button">Close pyramid</button></form>
        </dialog>
      </>}
      <div className="sealed-tomb__map-wrap">{map}</div>
      <div className="sealed-tomb__interaction">
        {run && <>
          <div className="sealed-tomb__inventory">
            <div className="sealed-tomb__torches"><div className="sealed-tomb__inventory-label"><span>Torches</span><strong>{run.torchesRemaining} / 6</strong></div>
              <div className="sealed-tomb__torch-row" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <i key={index} data-lit={index < run.torchesRemaining || undefined} />)}</div></div>
            <div className="sealed-tomb__keys"><div className="sealed-tomb__inventory-label"><span>Keys found</span><strong>{run.keys} / 3</strong></div><span aria-hidden="true">⚿ ⚿ ⚿</span></div>
          </div>
          <div className="sealed-tomb__relics" aria-label="Your collected relics"><span>Relic sets<br /><b>Room prizes ×{run.relicMultiplier}</b></span>
            {relicKinds.map(relic => <span key={relic} className="sealed-tomb__relic" aria-label={`${relicLabels[relic]} relics: ${run.relics[relic]}`}>
              <img src={relicArt[relic]} alt="" /><small>{run.relics[relic]}</small></span>)}
          </div>
          <p className="sealed-tomb__combo-note">A Sun, Moon and Serpent set raises all room prizes by another ×1.</p>
          {run.phase === 'explore' ? <>
            <div className="sealed-tomb__choices-heading"><h3>Choose a door</h3><span>Level {run.path.length + 1} of {levels.length} · one torch</span></div>
            <div className="sealed-tomb__choices" aria-label="Chamber rewards">
              {run.choices.map(choice => <div key={choice.id} className="sealed-tomb__choice">
                <strong>{choiceName(choice)}</strong>
                <span>
                  {choice.kind === 'coin' ? '2×–4× expedition stake' : choice.kind === 'relic' ? '1× stake and a set relic' : '1× stake and a key'}
                </span>
              </div>)}
            </div>
            <button type="button" className="sealed-tomb__collect" disabled={blocked || pending !== null} onClick={() => submit('collect')}>Collect {money(run.bankedPoints, runUnit)} &amp; leave</button>
          </> : <div className="sealed-tomb__finale">
            <img src={art.sarcophagus} alt="The unlocked golden sarcophagus" /><span className="sealed-tomb__eyebrow">Three keys. The final chamber.</span>
            <h3>The sarcophagus opens</h3><p>Your secured treasure is safe. Reveal an additional 8×, 12× or 20× your funded stake.</p>
            <button type="button" className="sealed-tomb__entry-button" disabled={blocked || pending !== null} onClick={() => submit('open-sarcophagus')}>Open the sarcophagus</button>
          </div>}
          <p className="sealed-tomb__funded-stake">Expedition stake {money(run.fundedWagerPoints, runUnit)} · No additional wager during this expedition.</p>
          {previousRoom && <div className="sealed-tomb__receipt" role="status"><span className="sealed-tomb__eyebrow">Last discovery · room {previousRoom.step}</span>
            <p>{choiceName(previousRoom)} <strong>+{money(previousRoom.awardPoints, runUnit)}</strong></p>
            <small>Room value before your relic-set multiplier.</small></div>}
        </>}
        {result && <div className="sealed-tomb__completion">
          <img src={result.reason === 'sarcophagus' ? art.sarcophagus : art.chest} alt="" /><span className="sealed-tomb__eyebrow">Expedition complete</span>
          <h3>{result.reason === 'sarcophagus' ? 'The pharaoh’s hidden fortune' : 'Your discoveries are yours'}</h3>
          <strong>{money(result.payoutPoints, resultUnit)}</strong>
          <p>{result.roomsOpened} {result.roomsOpened === 1 ? 'chamber' : 'chambers'} explored · {result.keys} {result.keys === 1 ? 'key' : 'keys'} found<br />Your reward has been added to your game balance.</p>
          <dl className="sealed-tomb__breakdown"><div><dt>Secured entry</dt><dd>{money(result.basePoints, resultUnit)}</dd></div>
            <div><dt>Room prizes ×{result.relicMultiplier}</dt><dd>{money(result.roomPoints * result.relicMultiplier, resultUnit)}</dd></div>
            {result.finalePoints > 0 && <div><dt>Sarcophagus</dt><dd>{money(result.finalePoints, resultUnit)}</dd></div>}</dl>
          <button type="button" className="sealed-tomb__return" disabled={blocked || pending !== null} onClick={() => submit('dismiss')}>Return to the reels</button>
        </div>}
      </div>
    </div>
    {!run && !result && <p className="sealed-tomb__promise"><strong>5×</strong> expedition stake secured on entry</p>}
    {!result && <details className="sealed-tomb__rules"><summary>How the Sealed Tomb works</summary>
      <p>Collect {funding.requiredSigils} {fundingLabel} for an expedition ticket. {charge?.stakeRule ?? 'Saved sigils fund the expedition at their average wager.'} There’s no additional charge to enter. Each expedition starts with six torches and 5× its stake secured.</p>
      <p>Each room uses one torch. Coins give the largest immediate room prizes. Relics form Sun, Moon and Serpent sets that multiply all room prizes. Keys unlock the sarcophagus at three. Your entry reward and sarcophagus prize are separate from the relic multiplier.</p>
      <p>You can collect and leave while exploring. The last torch collects your reward automatically. Three keys lead straight to the sarcophagus. All expedition rewards are added to your game balance when the expedition ends.</p>
    </details>}
    <div className="sealed-tomb__status" role="status" aria-live="polite">{actionPending || localPending ? 'Confirming your expedition…' : pending ? 'A saved action needs to finish before you continue.' : ''}</div>
    {foundRelics && <span className="sealed-tomb__sr">{relicKinds.map(relic => `${foundRelics[relic]} ${relicLabels[relic]} relics`).join(', ')}.</span>}
  </section>
}
