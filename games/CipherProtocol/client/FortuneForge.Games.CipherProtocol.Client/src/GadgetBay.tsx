import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { GADGETS, type Gadget } from './contracts.js'
import type { Frame } from './useCipherProtocol.js'
import { CABINET_TIMING, eventPresentationPlan } from './effects/eventPresentation.js'
import { EFFECT_ATLASES } from './effects/atlasRegistry.js'
import { FrameSprite } from './effects/FrameSprite.js'
import gadgetAtlas from './assets/gadgets.png?no-inline'
import maskedDecoy from './assets/gadgets/decoy-masked-v2.png?no-inline'
import './GadgetBay.css'

export function GadgetBay({ gadget, reel, frame, reducedMotion }: { gadget: Gadget; reel: number; frame: Frame | null; reducedMotion: boolean }) {
  const event = frame?.event, ownEvent = event?.reel === reel
  const plan = ownEvent && event ? frame?.plan ?? eventPresentationPlan(event, EFFECT_ATLASES) : undefined
  const atMs = frame?.mark?.atMs ?? 0
  const arrival = ownEvent && event?.type === 'intel-collected' ? plan?.intelFlights.filter(flight => flight.arrivalMs <= atMs).at(-1) : undefined
  const closing = ownEvent && event?.type === 'gadget-hidden' && !frame?.committed
  const active = ownEvent && !!event && ['gadget-activated', 'wilds-added', 'ways-expanded', 'symbols-removed', 'wilds-copied'].includes(event.type)
  const charge = closing ? 0 : ownEvent && event?.type === 'intel-collected' && !frame?.committed && plan?.initialChargeKnown ? arrival?.charge ?? plan.initialCharge : gadget.charge
  const upgrading = ownEvent && event?.type === 'chip-upgraded' && frame?.committed
  const [upgradeFeedback, setUpgradeFeedback] = useState(false)
  useLayoutEffect(() => { if (upgrading) setUpgradeFeedback(true); else if (!gadget.elite) setUpgradeFeedback(false) }, [upgrading, gadget.elite])
  const hit = arrival ? `${event?.sequence}:${arrival.arrivalMs}` : upgrading ? `${event?.sequence}:upgrade` : undefined
  const element = useRef<HTMLDivElement>(null)
  const flashElement = useRef<HTMLSpanElement>(null)
  const animations = useRef<Animation[]>([]), playedHit = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    if (reducedMotion || !frame) { animations.current.forEach(animation => animation.cancel()); animations.current = []; playedHit.current = undefined; return }
    if (!hit || hit === playedHit.current || !element.current?.animate) return
    animations.current.forEach(animation => animation.cancel())
    playedHit.current = hit
    const cycles = upgrading ? 3 : 2, duration = upgrading ? CABINET_TIMING.upgradeJoltMs : CABINET_TIMING.arrivalJoltMs
    const jolt = element.current.animate(Array.from({ length: cycles * 4 + 1 }, (_, index) => ({ transform: `translateX(${[0, -3, 0, 3][index % 4]}px)` })), { duration, easing: 'linear' })
    const punch = upgrading ? element.current.animate([{ scale: '1' }, { scale: '1.05', offset: .5 }, { scale: '1' }], { duration: CABINET_TIMING.upgradeJoltMs, easing: 'ease-out' }) : undefined
    const hold = upgrading ? CABINET_TIMING.upgradeFlashHoldMs : CABINET_TIMING.arrivalFlashHoldMs
    const flash = flashElement.current?.animate([{ opacity: 1 }, { opacity: 1, offset: hold / (hold + CABINET_TIMING.flashDecayMs) }, { opacity: 0 }], { duration: hold + CABINET_TIMING.flashDecayMs })
    animations.current = [jolt, punch, flash].filter((animation): animation is Animation => !!animation)
  }, [hit, reducedMotion, upgrading, frame])
  useLayoutEffect(() => () => { animations.current.forEach(animation => animation.cancel()) }, [])
  const actorPlaying = !reducedMotion && active && event?.type === 'wilds-added' && event.gadget === 'DRONE' && event.positions.length > 0 && !!EFFECT_ATLASES['drone-actor']
  const index = gadget.kind ? GADGETS.indexOf(gadget.kind) : -1
  const artwork = gadget.kind === 'DECOY'
    ? { backgroundImage: `url("${maskedDecoy}")`, backgroundSize: 'contain', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' }
    : { backgroundImage: `url("${gadgetAtlas}")`, backgroundPosition: `${index % 2 * 100}% ${Math.floor(index / 2) / 2 * 100}%` }
  return <div ref={element} className={`cp-bay${gadget.elite ? ' cp-bay--elite' : ''}${active ? ' cp-bay--active' : ''}${closing ? ' cp-bay--closing' : ''}`}
    data-kind={gadget.kind} data-charge={charge} aria-label={`Reel ${reel + 1}, ${gadget.kind ?? 'unrevealed gadget'}, charge ${charge} of 3${gadget.elite ? ', Elite' : ''}`}
    style={{ '--cp-door-duration': `${closing ? CABINET_TIMING.doorCloseMs : CABINET_TIMING.doorOpenMs}ms`, '--cp-elite-sweep': `${CABINET_TIMING.eliteSweepMs}ms`, '--cp-elite-heat': `${CABINET_TIMING.eliteHeatMs}ms` } as CSSProperties}>
    {gadget.kind && !actorPlaying && <span className={`cp-gadget-art cp-gadget-art--${gadget.kind.toLowerCase()}`} aria-hidden="true" style={artwork}>
      {gadget.kind === 'EMP' && !active && !reducedMotion && <FrameSprite effect="emp-sparks-idle" />}
    </span>}
    <div className="cp-shutter" style={{ '--charge': charge } as CSSProperties} aria-hidden="true">{[0, 1, 2].map(panel => <span className="cp-door-panel" key={panel}><i /><i /></span>)}</div>
    <span ref={flashElement} className="cp-bay-hit" aria-hidden="true" />
    {gadget.elite && <><span className={`cp-elite-plating${upgradeFeedback ? ' cp-elite-plating--upgrading' : ''}`} aria-hidden="true" /><span className="cp-bay-label">ELITE</span></>}
    <div className="cp-charge" aria-hidden="true">{[1, 2, 3].map(level => <i key={level} className={charge >= level ? 'lit' : ''} />)}</div>
  </div>
}
