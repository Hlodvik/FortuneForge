import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useSlotDialog } from '@fortuneforge/slot-client-core'
import { CROOKED_ROAD_ARTWORK, CROOKED_ROAD_SYMBOL_IMAGES } from './symbols'
import { decodeRoadFeature, decodeRoadState, ROAD_DESTINATIONS, ROAD_ENTRY_CELL, roadPaths, roadTilePorts, type RoadAction, type RoadBonus,
  roadConnectedCells, type RoadDestination, type RoadTile } from './road'
import { RoadTileDrawing } from './RoadTileDrawing'
import './CrookedRoadPanel.css'
import './RoadBuilder.css'

const destinations = Object.keys(ROAD_DESTINATIONS) as RoadDestination[]
const tileLabels = { straight: 'Straight', corner: 'Bend', junction: 'Junction' } as const
const currency = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' })
const money = (points: number, pointValue: number) => currency.format(points * pointValue / 100)

function RoadBonusExperience({ bonus, completed, blocked, pointValue, submit }: {
  bonus: RoadBonus
  completed: boolean
  blocked: boolean
  pointValue: number
  submit: (action: Omit<RoadAction, 'expectedRevision'>) => void
}) {
  const choiceRequired = !completed && bonus.choice === null && (bonus.kind === 'hill' || bonus.kind === 'well' && bonus.step === 0)
  return <section className={`crooked-road__bonus crooked-road__bonus--${bonus.kind}`} aria-label={ROAD_DESTINATIONS[bonus.kind].label}>
    <div className="crooked-road__bonus-heading">
      <div><span className="crooked-road__eyebrow">{completed ? 'Journey complete' : 'Finbar’s journey'}</span><h3>{ROAD_DESTINATIONS[bonus.kind].label}</h3></div>
      <div className="crooked-road__bonus-total"><span>Journey win</span><strong>{money(bonus.awardPoints, pointValue)}</strong></div>
    </div>
    <p className="crooked-road__funded-stake">Funded stake {money(bonus.fundedWagerPoints, pointValue)} · Journey spins cost no additional wager.</p>
    {bonus.kind === 'well' && <>
      <p>{choiceRequired ? 'Choose the spring where Finbar will cast his first wish.' :
        `Wish ${Math.min(bonus.step + 1, bonus.totalSteps)} of ${bonus.totalSteps} · Wild ripples spread from your chosen spring.`}</p>
      <div className="crooked-road__spring-choices" role="group" aria-label="Choose a Wishing Well spring">
        {['Upper spring', 'Middle spring', 'Lower spring'].map((label, choice) =>
          <button key={label} type="button" disabled={blocked || !choiceRequired} aria-pressed={bonus.choice === choice}
            onClick={() => submit({ action: 'choose-spring', choice })}>
            <span aria-hidden="true">◉</span>{label}
          </button>)}
      </div>
      <p className="crooked-road__board-note">The reels show your wish and its expanding wild ripple.</p>
      {!choiceRequired && !completed && <p className="crooked-road__next-step">Use Spin to reveal the next wish.</p>}
    </>}
    {bonus.kind === 'fort' && <>
      <p>Fairy coins stay put. Every new coin restores three respins.</p>
      <div className="crooked-road__fort-play">
        <div className="crooked-road__coin-grid" aria-label="Fairy Fort held coins">
          {(bonus.held ?? Array<number>(9).fill(0)).map((score, cell) =>
            <span key={cell} className="crooked-road__coin-cell" data-held={score > 0 || undefined}
              aria-label={`Position ${cell + 1}: ${score > 0 ? `${score} coin value held` : 'empty'}`}>
              {score > 0 ? <><img src={CROOKED_ROAD_ARTWORK.goldPot} alt="" /><strong>{score}</strong></> : <span aria-hidden="true">✧</span>}
            </span>)}
        </div>
        <div className="crooked-road__respins"><strong>{bonus.respinsRemaining}</strong><span>respins left</span>
          <div aria-hidden="true">{[0, 1, 2].map(index => <span key={index} data-lit={index < bonus.respinsRemaining || undefined}>☘</span>)}</div>
          <small>Reveal {bonus.step} of at most {bonus.totalSteps}</small>
        </div>
      </div>
      <p className="crooked-road__next-step">{completed ? 'Finbar’s fairy-coin collection is complete.' : 'Use Spin to search the fort again.'}</p>
    </>}
    {bonus.kind === 'hill' && <>
      <p>Three chambers, three choices. Pick a door, then use Spin to reveal its treasure.</p>
      <div className="crooked-road__doors" role="group" aria-label={`Choose a door for chamber ${Math.min(bonus.step + 1, 3)}`}>
        {[0, 1, 2].map(index => {
          const door = bonus.doors.find(entry => entry.index === index)
          return <button key={index} type="button" disabled={blocked || !choiceRequired}
            aria-pressed={bonus.choice === index || completed && door?.selected === true} data-revealed={door?.revealed || undefined}
            aria-label={`Door ${index + 1}${door?.revealed && door.prizePoints !== null ? `, ${money(door.prizePoints, pointValue)}` : ''}`}
            onClick={() => submit({ action: 'choose-door', choice: index })}>
            <img src={CROOKED_ROAD_SYMBOL_IMAGES.FREE} alt="" />
            <span>Door {index + 1}</span>
            {door?.revealed && door.prizePoints !== null && <strong>{money(door.prizePoints, pointValue)}</strong>}
          </button>
        })}
      </div>
      <p className="crooked-road__next-step">{completed ? 'All three chambers explored.' : `Chamber ${Math.min(bonus.step + 1, 3)} of 3${bonus.choice !== null ? ' · Your door is ready. Use Spin to open it.' : ''}`}</p>
    </>}
  </section>
}

export type CrookedRoadPanelProps = {
  state: unknown | null
  feature: unknown | null
  spinKey: number
  isSpinning: boolean
  reducedMotion: boolean
  pointValueInCents: number
  actionPending: boolean
  disabled?: boolean
  error?: string | null
  onAction: (action: unknown) => Promise<void>
  onOpen?: () => void
  onPresentationBusyChange?: (busy: boolean) => void
}

type RoadSelection =
  | { source: 'ready'; id: string; rotation: number }
  | { source: 'map'; cell: number }
  | null

export function CrookedRoadPanel(props: CrookedRoadPanelProps) {
  const { state, isSpinning, reducedMotion, pointValueInCents, actionPending, error, onAction,
    onPresentationBusyChange, disabled = false, onOpen } = props
  const road = useMemo(() => decodeRoadState(state), [state])
  const feature = useMemo(() => decodeRoadFeature(props.feature), [props.feature])
  const paths = useMemo(() => road ? roadPaths(road.board) : {}, [road])
  const connected = useMemo(() => new Set(road ? roadConnectedCells(road.board) : []), [road])
  const [selection, setSelection] = useState<RoadSelection>(null)
  const [goal, setGoal] = useState<RoadDestination>('well')
  const [builderOpen, setBuilderOpen] = useState(false)
  const [hoveredCell, setHoveredCell] = useState<number | null>(null)
  const [localPending, setLocalPending] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const [dismissedBonusId, setDismissedBonusId] = useState<string | null>(null)
  const cells = useRef<(HTMLButtonElement | null)[]>([])
  const actionGuard = useRef(false)
  const seenTickets = useRef(new Set<string>())
  const dragged = useRef<{ id: string; rotation: number } | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const headingId = useId()
  const instructionsId = useId()
  const activeBonus = road?.activeBonus ?? null
  const bonus = activeBonus ?? (feature?.completed && feature.bonus.id !== dismissedBonusId ? feature.bonus : null)
  const completed = activeBonus === null && bonus !== null && feature?.completed === true
  const builderVisible = builderOpen && road !== null && bonus === null
  const editingBlocked = disabled || isSpinning || actionPending || localPending || activeBonus !== null
  const readyTile = selection?.source === 'ready' ? road?.hand.find(tile => tile.id === selection.id) : undefined
  const selectedCell = selection?.source === 'map' ? selection.cell : null
  const mapTile = selectedCell === null ? null : road?.board[selectedCell]
  const selectedTile = readyTile && selection?.source === 'ready'
    ? { ...readyTile, rotation: selection.rotation } : mapTile
  const closeBuilder = () => {
    if (actionGuard.current) return
    setBuilderOpen(false)
    setSelection(null)
    setHoveredCell(null)
  }
  const dialogRef = useSlotDialog(builderVisible, () => {
    if (actionGuard.current) return
    if (selection) setSelection(null)
    else closeBuilder()
  }, closeButton)

  useEffect(() => {
    if (!road) return
    const newTicket = road.tickets.some(ticket => !seenTickets.current.has(ticket.id))
    if (newTicket && !bonus && !isSpinning && !disabled) {
      onOpen?.()
      setBuilderOpen(true)
    }
    if (!isSpinning && !disabled) seenTickets.current = new Set(road.tickets.map(ticket => ticket.id))
  }, [road, bonus, isSpinning, disabled, onOpen])

  useEffect(() => {
    if (activeBonus) setBuilderOpen(false)
  }, [activeBonus?.id])

  useEffect(() => {
    if (selection?.source === 'ready' && !readyTile || selection?.source === 'map' && !mapTile) setSelection(null)
  }, [selection, readyTile, mapTile])

  const presentationBusy = builderVisible || completed
  useEffect(() => {
    onPresentationBusyChange?.(presentationBusy)
    return () => onPresentationBusyChange?.(false)
  }, [presentationBusy, onPresentationBusyChange])

  function openBuilder() {
    if (disabled || isSpinning || actionPending) return
    onOpen?.()
    onPresentationBusyChange?.(true)
    setBuilderOpen(true)
  }

  async function perform(action: Omit<RoadAction, 'expectedRevision'>) {
    if (!road || actionGuard.current || disabled || isSpinning || actionPending) return
    actionGuard.current = true
    setLocalPending(true)
    setLocalError(null)
    setHint(null)
    try {
      await onAction({ ...action, expectedRevision: road.revision })
      if (action.action === 'place' && action.cellIndex !== undefined) {
        setSelection({ source: 'map', cell: action.cellIndex })
        setHoveredCell(null)
      } else if (action.action === 'remove') {
        setSelection(current => current?.source === 'map' && current.cell === action.cellIndex ? null : current)
      }
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : 'The road could not be updated. Try again.')
    } finally {
      actionGuard.current = false
      setLocalPending(false)
    }
  }
  const submit = (action: Omit<RoadAction, 'expectedRevision'>) => { void perform(action) }

  function selectReady(tile: RoadTile) {
    if (editingBlocked) return
    setSelection(current => current?.source === 'ready' && current.id === tile.id
      ? current : { source: 'ready', id: tile.id, rotation: tile.rotation })
    setHint(null)
  }
  function rotateSelection() {
    if (editingBlocked) return
    if (selection?.source === 'ready') setSelection({ ...selection, rotation: (selection.rotation + 1) % 4 })
    else if (selectedCell !== null && mapTile) submit({ action: 'rotate', cellIndex: selectedCell, rotation: (mapTile.rotation + 1) % 4 })
  }
  function placeReady(cell: number, held = selection?.source === 'ready' ? selection : null) {
    if (!road || !held || editingBlocked) return
    const handIndex = road.hand.findIndex(tile => tile.id === held.id)
    if (handIndex < 0) return
    submit({ action: 'place', handIndex, cellIndex: cell, rotation: held.rotation })
  }
  function chooseCell(cell: number) {
    if (!road || editingBlocked) return
    if (readyTile && selection?.source === 'ready') { placeReady(cell); return }
    if (road.board[cell]) {
      if (selection?.source === 'map' && selection.cell === cell) rotateSelection()
      else { setSelection({ source: 'map', cell }); setHint(null) }
    } else {
      setSelection(null)
      setHint('Choose a ready tile first, then tap a square to place it.')
    }
  }
  function cellKey(event: KeyboardEvent<HTMLButtonElement>, cell: number) {
    const offsets: Readonly<Record<string, number>> = { ArrowUp: -3, ArrowRight: 1, ArrowDown: 3, ArrowLeft: -1 }
    if (event.key in offsets) {
      event.preventDefault()
      const target = cell + offsets[event.key]!
      if (target < 0 || target > 8 || event.key === 'ArrowRight' && cell % 3 === 2 || event.key === 'ArrowLeft' && cell % 3 === 0) return
      cells.current[target]?.focus()
    } else if (!editingBlocked && event.key.toLowerCase() === 'r') {
      event.preventDefault()
      if (selection?.source === 'ready') rotateSelection()
      else if (road?.board[cell]) {
        setSelection({ source: 'map', cell })
        submit({ action: 'rotate', cellIndex: cell, rotation: (road.board[cell]!.rotation + 1) % 4 })
      }
    } else if (!editingBlocked && (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault()
      if (road?.board[cell]) submit({ action: 'remove', cellIndex: cell })
    }
  }

  if (!road) return <section className="crooked-road" aria-label="The Crooked Road">
    <p role="status">{state == null ? 'Unfolding Finbar’s road map…' : 'The road map could not be read. Reload to restore your journey.'}</p>
  </section>
  const reserveCount = Object.values(road.reserveTileCounts).reduce((total, count) => total + count, 0)
  const availableDestinations = destinations.filter(id => road.reachableDestinations.includes(id) && paths[id])
  const target = ROAD_DESTINATIONS[goal]
  const routeReady = availableDestinations.includes(goal)
  const firstTicket = road.tickets[0]
  const goalHint = routeReady ? target.label + ' connected.'
    : !connected.has(ROAD_ENTRY_CELL) ? 'Begin at the village gate below.'
    : 'Follow the glowing road toward ' + target.label + '.'
  const saving = actionPending || localPending
  const tileHint = saving ? 'Saving your road…' : hint ?? (selectedTile
    ? selection?.source === 'ready' ? 'Tap a square to place this piece. Rotate to turn it.' : 'Tap this piece again to turn it, or use Rotate.'
    : 'Choose a piece, then tap a square on the map.')
  const departureHint = !routeReady ? 'Connect the village gate to ' + target.label + '.'
    : !firstTicket ? 'Your road is ready. Earn a ticket to begin.'
    : '1 ticket · saved stake ' + money(firstTicket.fundedWagerPoints, pointValueInCents) + ' · no extra wager'

  const builder = builderVisible ? createPortal(
    <div className="road-builder-backdrop" onPointerDownCapture={onOpen}
      style={{ '--road-scene-art': 'url("' + CROOKED_ROAD_ARTWORK.backgrounds.village + '")' } as CSSProperties}>
      <section className="road-builder" role="dialog" aria-modal="true" aria-labelledby={headingId + '-builder'}
        aria-describedby={instructionsId} ref={dialogRef} tabIndex={-1} data-saving={saving || undefined}>
        <header className="road-builder__header">
          <div><span className="crooked-road__eyebrow">The Crooked Road</span><h2 id={headingId + '-builder'}>Finbar’s map</h2></div>
          <button ref={closeButton} type="button" disabled={saving} onClick={closeBuilder} aria-label="Back to reels">
            {road.tickets.length > 0 ? 'Save for later' : 'Back to reels'} <span aria-hidden="true">×</span></button>
        </header>
        <div className="road-builder__layout">
          <div className="road-builder__board-area">
            <div className="crooked-road__map-wrap" onPointerLeave={() => setHoveredCell(null)}
              style={{ '--crooked-map-art': 'url("' + CROOKED_ROAD_ARTWORK.mapBoard + '")' } as CSSProperties}>
              {destinations.map(id => <button key={id} type="button" disabled={saving}
                className={'crooked-road__map-destination crooked-road__map-destination--' + id}
                aria-label={'Build toward ' + ROAD_DESTINATIONS[id].label} aria-pressed={goal === id}
                data-goal={goal === id || undefined} data-connected={availableDestinations.includes(id) || undefined}
                onClick={() => { setGoal(id); setHint(null) }}>
                <span>{ROAD_DESTINATIONS[id].label}</span>
                {availableDestinations.includes(id) && <span aria-hidden="true"> ✓</span>}
              </button>)}
              <div className="crooked-road__map" role="group" aria-label="Three by three road map">
                {road.board.map((tile, cell) => {
                  const preview = hoveredCell === cell && selection?.source === 'ready' && selectedTile
                  const label = 'Row ' + (Math.floor(cell / 3) + 1) + ', column ' + (cell % 3 + 1) + ': ' + (cell === ROAD_ENTRY_CELL ? 'village gate; ' : '')
                    + (tile ? tileLabels[tile.kind] + ' facing ' + roadTilePorts(tile).join(' and ') : 'empty')
                    + (readyTile ? tile ? '; swap with selected ready tile' : '; place selected ready tile' : tile ? '; select to edit' : '; choose a ready tile first')
                  return <button key={cell} type="button" className="crooked-road__cell"
                    ref={element => { cells.current[cell] = element }} disabled={editingBlocked}
                    data-selected={selectedCell === cell || undefined} data-connected={connected.has(cell) || undefined}
                    data-on-path={paths[goal]?.includes(cell) || undefined} data-entry={cell === ROAD_ENTRY_CELL || undefined}
                    data-preview={preview ? tile ? 'swap' : 'place' : undefined}
                    aria-label={label} aria-pressed={selectedCell === cell} onClick={() => chooseCell(cell)}
                    onKeyDown={event => cellKey(event, cell)} onPointerEnter={() => setHoveredCell(cell)}
                    onFocus={() => setHoveredCell(cell)}
                    onDragOver={event => { if (dragged.current && !editingBlocked) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setHoveredCell(cell) } }}
                    onDrop={event => { event.preventDefault(); const held = dragged.current; dragged.current = null; if (held) placeReady(cell, { source: 'ready', ...held }) }}
                    onContextMenu={event => { event.preventDefault(); if (tile && !editingBlocked) submit({ action: 'remove', cellIndex: cell }) }}>
                    {tile ? <RoadTileDrawing tile={tile} /> : <span className="crooked-road__empty" aria-hidden="true">+</span>}
                    {preview && <span className="road-builder__preview" aria-hidden="true"><RoadTileDrawing tile={selectedTile} /><small>{tile ? 'Swap' : 'Place'}</small></span>}
                  </button>
                })}
              </div>
              <span className="crooked-road__entrance">↑ Start here</span>
            </div>
            <p className="road-builder__connection" role="status" data-ready={routeReady || undefined}>{goalHint}</p>
          </div>
          <aside className="road-builder__sidebar">
            <div className="road-builder__destination">
              <span className="crooked-road__eyebrow">Your chosen bonus</span>
              <h3>{target.label}</h3><p>{target.description}</p>
            </div>
            <div className="road-builder__pieces">
            <h3>Your pieces</h3>
            <div className="crooked-road__hand" role="group" aria-label="Select a ready road tile">
              {[0, 1].map(index => {
                const tile = road.hand[index]
                const selected = tile && selection?.source === 'ready' && selection.id === tile.id
                return <button key={index} type="button" disabled={editingBlocked || !tile} aria-pressed={Boolean(selected)}
                  draggable={!editingBlocked && Boolean(tile)}
                  aria-label={tile ? 'Select ready ' + tileLabels[tile.kind].toLowerCase() + ' tile ' + (index + 1) : 'Ready slot ' + (index + 1) + ', empty'}
                  onClick={() => tile && selectReady(tile)}
                  onKeyDown={event => { if (event.key.toLowerCase() === 'r' && selected) { event.preventDefault(); rotateSelection() } }}
                  onDragStart={event => {
                    if (!tile || editingBlocked) { event.preventDefault(); return }
                    const rotation = selected && selection?.source === 'ready' ? selection.rotation : tile.rotation
                    dragged.current = { id: tile.id, rotation }; selectReady(tile); event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', tile.id)
                  }}
                  onDragEnd={() => { dragged.current = null; setHoveredCell(null) }}>
                  {tile ? <><RoadTileDrawing tile={selected && selection?.source === 'ready' ? { ...tile, rotation: selection.rotation } : tile} /><span>{tileLabels[tile.kind]}</span></>
                    : <span>Earn tiles by spinning</span>}
                </button>
              })}
            </div>
            {road.queuedTiles.length + reserveCount > 0 && <small className="road-builder__queue">+{road.queuedTiles.length + reserveCount} saved</small>}
            </div>
            <div className="road-builder__context" aria-label="Selected tile controls">
              <p id={instructionsId} role="status">{tileHint}</p>
              <div className="road-builder__tile-actions">
                <button type="button" disabled={editingBlocked || !selectedTile} onClick={rotateSelection}><span aria-hidden="true">↻</span> Rotate</button>
                {selection?.source === 'map' ? <button type="button" disabled={editingBlocked}
                  onClick={() => submit({ action: 'remove', cellIndex: selection.cell })}><span aria-hidden="true">↩</span> Return</button>
                  : <button type="button" disabled={editingBlocked || !selectedTile} onClick={() => setSelection(null)}>Cancel</button>}
              </div>
            </div>
            <div className="road-builder__ticket">
              <div><strong>{road.tickets.length} journey {road.tickets.length === 1 ? 'ticket' : 'tickets'}</strong>
                <small>{road.funding.spins} / {road.funding.requiredSpins} spins</small></div>
              <progress max={road.funding.requiredSpins} value={road.funding.spins} aria-label="Paid spins toward the next journey ticket" />
            </div>
            <div className="road-builder__departure">
              <button type="button" disabled={editingBlocked || !routeReady || !firstTicket}
                aria-label={'Set off to ' + target.label} onClick={() => submit({ action: 'set-off', destination: goal })}>Set off <span aria-hidden="true">→</span></button>
              <small>{departureHint}</small>
            </div>
            <details className="road-builder__help"><summary>How to play</summary><div>
              <p>Join the bottom village gate to the Well, Fort or Hill. Tap a destination on the map to choose its bonus.</p>
              <p>Choose a piece, then tap a square to place it. Rotate joins the gold edges. Tap an occupied square with a ready piece to swap; Return puts a map piece back in your hand.</p>
              <p>Paid spins earn pieces and fund journey tickets. Building alone pays nothing. A complete road and one ticket start the chosen bonus at its saved stake, with no extra wager.</p>
              <p>You can drag pieces too. R rotates, Delete returns a map piece, and Escape cancels selection or returns to the reels.</p>
            </div></details>
            {(error || localError) && <p className="road-builder__feedback" role="alert">{error ?? localError}</p>}
          </aside>
        </div>
      </section>
    </div>, document.body) : null

  return <>
    <section className={'crooked-road' + (bonus ? '' : ' crooked-road--summary')} aria-labelledby={headingId}
      data-bonus-active={bonus !== null || undefined} data-feature-kind={bonus?.kind}
      onFocusCapture={onOpen} onPointerDownCapture={onOpen}>
      <header className="crooked-road__heading">
        <img className="crooked-road__portrait" src={CROOKED_ROAD_ARTWORK.finbar} alt="Finbar the Wayward" />
        <div><span className="crooked-road__eyebrow">{bonus ? 'Finbar’s Otherworld journey' : 'Your road to the bonus'}</span>
          <h2 id={headingId}>{bonus ? ROAD_DESTINATIONS[bonus.kind].label : 'Finbar’s road map'}</h2></div>
        <span className="crooked-road__journey-count">{road.tickets.length}<span>tickets ready</span></span>
      </header>
      {!bonus && <div className="road-builder__summary">
        <p>Connect a gold road from the village gate to the Well, Fort or Hill. Use one earned ticket to play that journey.</p>
        <progress max={road.funding.requiredSpins} value={road.funding.spins} aria-label="Paid spins toward the next journey ticket" />
        <small>{road.tickets.length > 0 ? 'Your funded journey is ready to build.' : road.funding.spins + ' / ' + road.funding.requiredSpins + ' paid spins toward the next ticket.'}</small>
        <button type="button" disabled={disabled || isSpinning || actionPending} onClick={openBuilder}>
          {road.tickets.length > 0 ? 'Use journey ticket' : 'Open road builder'} <span aria-hidden="true">→</span>
        </button>
        <small>{road.completedJourneys} journeys completed</small>
      </div>}
      {feature?.kind === 'hill' && !feature.completed && activeBonus?.id === feature.bonus.id &&
        <p className="crooked-road__previous-door" role="status">Previous chamber: {feature.bonus.doors.filter(door => door.revealed && door.prizePoints !== null)
          .map(door => 'Door ' + (door.index + 1) + ' revealed ' + money(door.prizePoints!, pointValueInCents)).join('. ')}</p>}
      {bonus && <RoadBonusExperience bonus={bonus} completed={completed} blocked={disabled || isSpinning || actionPending || localPending || completed}
        pointValue={pointValueInCents} submit={submit} />}
      {completed && bonus && <button className="crooked-road__return" type="button" onClick={() => {
        setDismissedBonusId(bonus.id)
        if (road.tickets.length > 0) setBuilderOpen(true)
      }}>Return to the road</button>}
    </section>
    {builder}
  </>
}
