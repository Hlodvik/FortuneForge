import { useLayoutEffect, useRef } from 'react'
import { GADGETS, type Gadget } from './contracts.js'
import type { Frame } from './useCipherProtocol.js'
import { CABINET_TIMING, eventPresentationPlan } from './effects/eventPresentation.js'
import { EFFECT_ATLASES } from './effects/atlasRegistry.js'
import { FrameSprite } from './effects/FrameSprite.js'
import gadgetAtlas from './assets/gadgets.png?no-inline'
import maskedDecoy from './assets/gadgets/decoy-masked-v2.png?no-inline'
import './GadgetBay.css'

const CIPHER_KEYS = ['7A', 'C9', '2F', 'E4', 'B6', '09', 'D3']

export function GadgetBay({ gadget, reel, frame, reducedMotion }: { gadget: Gadget; reel: number; frame: Frame | null; reducedMotion: boolean }) {
  const event = frame?.event, ownEvent = event?.reel === reel
  const plan = ownEvent && event ? frame?.plan ?? eventPresentationPlan(event, EFFECT_ATLASES) : undefined
  const atMs = frame?.mark?.atMs ?? 0
  const arrival = ownEvent && event?.type === 'intel-collected' ? plan?.intelFlights.filter(flight => flight.arrivalMs <= atMs).at(-1) : undefined
  const resetting = ownEvent && event?.type === 'gadget-hidden' && !frame?.committed
  const active = ownEvent && !!event && ['gadget-activated', 'wilds-added', 'ways-expanded', 'symbols-removed', 'wilds-copied'].includes(event.type)
  const charge = resetting ? 0 : ownEvent && event?.type === 'intel-collected' && !frame?.committed && plan?.initialChargeKnown ? arrival?.charge ?? plan.initialCharge : gadget.charge
  const upgrading = ownEvent && event?.type === 'chip-upgraded' && frame?.committed
  const hit = arrival ? `${event?.sequence}:${arrival.arrivalMs}` : upgrading ? `${event?.sequence}:upgrade` : undefined
  const flashElement = useRef<HTMLSpanElement>(null)
  const animations = useRef<Animation[]>([]), playedHit = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    if (reducedMotion || !frame) { animations.current.forEach(animation => animation.cancel()); animations.current = []; playedHit.current = undefined; return }
    if (!hit || hit === playedHit.current || !flashElement.current?.animate) return
    animations.current.forEach(animation => animation.cancel())
    playedHit.current = hit
    const hold = upgrading ? CABINET_TIMING.upgradeFlashHoldMs : CABINET_TIMING.arrivalFlashHoldMs
    animations.current = [flashElement.current.animate([{ opacity: .8 }, { opacity: .8, offset: hold / (hold + CABINET_TIMING.flashDecayMs) }, { opacity: 0 }], { duration: hold + CABINET_TIMING.flashDecayMs })]
  }, [hit, reducedMotion, upgrading, frame])
  useLayoutEffect(() => () => { animations.current.forEach(animation => animation.cancel()) }, [])
  const actorPlaying = !reducedMotion && active && event?.type === 'wilds-added' && event.gadget === 'DRONE' && event.positions.length > 0 && !!EFFECT_ATLASES['drone-actor']
  const index = gadget.kind ? GADGETS.indexOf(gadget.kind) : -1
  const artwork = gadget.kind === 'DECOY'
    ? { backgroundImage: `url("${maskedDecoy}")`, backgroundSize: 'contain', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' }
    : { backgroundImage: `url("${gadgetAtlas}")`, backgroundPosition: `${index % 2 * 100}% ${Math.floor(index / 2) / 2 * 100}%` }
  const phase = resetting ? 'rekeying' : active ? 'deploying' : charge >= 3 ? 'ready' : gadget.kind ? 'decrypting' : 'encrypted'
  const status = resetting ? 'RE-KEYING' : active ? 'DEPLOYING' : charge >= 3 ? 'LINK READY' : gadget.kind ? `${gadget.kind} · ${charge}/3` : 'ENCRYPTED'
  return <div className={`cp-bay cp-bay--terminal${gadget.elite ? ' cp-bay--elite' : ''}${active ? ' cp-bay--active' : ''}`}
    role="group" data-kind={gadget.kind} data-charge={charge} data-terminal-phase={phase}
    aria-label={`Mission terminal ${reel + 1}, ${gadget.kind ?? 'encrypted gadget'}, charge ${charge} of 3${gadget.elite ? ', Elite' : ''}${resetting ? ', re-keying' : active ? ', deploying' : ''}`}>
    <div className="cp-terminal-screen" aria-hidden="true">
      <div className="cp-terminal-matrix">{Array.from({ length: 12 }, (_, index) => <span key={index}>{CIPHER_KEYS[(reel * 2 + index) % CIPHER_KEYS.length]}</span>)}</div>
      {!gadget.kind && <svg className="cp-terminal-lock" viewBox="0 0 100 100" fill="none">
        <path d="M50 9 85 29V71L50 91 15 71V29Z" />
        <path d="M50 20 75 35V65L50 80 25 65V35Z" />
        <path d="M38 46V37a12 12 0 0 1 24 0v9M34 46h32v23H34Z" />
        <path d="M50 54v7M15 50H5M85 50h10M50 9V2M50 91v7" />
      </svg>}
      <svg className="cp-terminal-reticle" viewBox="0 0 100 100" fill="none"><path d="M8 31V16l8-8h15M69 8h15l8 8v15M92 69v15l-8 8H69M31 92H16l-8-8V69" /><path d="M44 8h12M92 44v12M56 92H44M8 56V44" /></svg>
      {gadget.kind && !actorPlaying && <span className={`cp-gadget-art cp-gadget-art--${gadget.kind.toLowerCase()}`} style={artwork}>
        {gadget.kind === 'EMP' && !active && !reducedMotion && <FrameSprite effect="emp-sparks-idle" />}
      </span>}
      {hit && !reducedMotion && <span key={hit} className={`cp-terminal-scan${upgrading ? ' cp-terminal-scan--elite' : ''}`} />}
      <span ref={flashElement} className="cp-terminal-flash" />
    </div>
    <div className="cp-terminal-header" aria-hidden="true"><span>NW / {String(reel + 1).padStart(2, '0')}</span><b>{gadget.elite ? 'ELITE' : 'LINK'}</b></div>
    <div className="cp-terminal-status" aria-hidden="true">{status}</div>
    <div className="cp-terminal-keys" aria-hidden="true">{[1, 2, 3].map(level => <span className={`cp-terminal-key${charge >= level ? ' cp-terminal-key--decoded' : ''}`} key={level}><i />{charge >= level ? ['I', 'II', 'III'][level - 1] : CIPHER_KEYS[(reel + level) % CIPHER_KEYS.length]}</span>)}</div>
  </div>
}
