// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SealedTombPanel, type SealedTombPanelProps } from '../src/SealedTombPanel'
import { slotState, ticketId, tombChargeFunding, tombRun, tombState } from './fixtures'

let host: HTMLDivElement
let root: Root
let props: SealedTombPanelProps
async function render() { await act(async () => root.render(<SealedTombPanel {...props} />)) }
const namedButton = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('button')]
  .find(button => button.getAttribute('aria-label') === label || button.textContent?.includes(label))!
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  props = { state: slotState().gameFeatureState, pointValueInCents: 25, reducedMotion: true,
    isSpinning: false, actionPending: false, onAction: vi.fn(async () => {}) }
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals() })

describe('The Sealed Tomb expedition', () => {
  it('shows the server-pinned scarab requirement without changing saved sigil progress', async () => {
    await render()
    expect(host.textContent).toContain('Land 3+ red scarabs anywhere on a paid spin to earn a sigil.')
    const progress = host.querySelector('progress')!
    const map = host.querySelector('.sealed-tomb__map')!
    expect(progress.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const legacy = tombState(5)
    props.state = slotState(5, { ...legacy, funding: { ...legacy.funding, minimumScarabs: 2,
      sigils: 5, averageWagerPoints: 12 } }).gameFeatureState
    await render()
    expect(host.textContent).toContain('Land 2+ red scarabs anywhere on a paid spin to earn a sigil.')
    expect(host.textContent).toContain('5 / 6 sigils')
    expect(host.querySelector('progress')?.value).toBe(5)
    expect(props.onAction).not.toHaveBeenCalled()
  })

  it('shows charge coming from paid spins and announces a ticket when the server awards it', async () => {
    props.state = slotState(39, { ...tombState(39), funding: tombChargeFunding(39) }).gameFeatureState
    await render()
    const progress = host.querySelector<HTMLProgressElement>('progress[aria-label="Expedition ticket charge"]')!
    expect(progress.max).toBe(40)
    expect(progress.value).toBe(39)
    expect(host.textContent).toContain('+1 charge per paid spin. +2 more for 3+ red scarabs anywhere.')
    expect(host.textContent).toContain('24% of the average paid bet')
    expect(namedButton('Enter the Sealed Tomb')).toBeUndefined()

    props.state = slotState(40, { ...tombState(40), funding: tombChargeFunding(),
      tickets: [{ id: ticketId, fundedWagerPoints: 2, rewardPointValueInCents: 6 }] }).gameFeatureState
    await render()
    expect(progress.value).toBe(0)
    expect(host.querySelector('.sealed-tomb__funding [aria-live="polite"]')?.textContent).toContain('Expedition ticket ready.')
    expect(host.querySelector('.sealed-tomb__funded-stake')?.textContent).toContain('Next expedition stake R\u00a00,12')
    expect(namedButton('Enter the Sealed Tomb').disabled).toBe(false)
  })

  it('shows saved progress finishing at full value and keeps that ticket distinct from new funding', async () => {
    props.state = slotState(5, { ...tombState(5), funding: {
      sigils: 5, requiredSigils: 6, averageWagerPoints: 2, chargePerPaidSpin: 1,
    } }).gameFeatureState
    await render()
    expect(host.textContent).toContain('5 / 6 sigils')
    expect(host.textContent).toContain('Finish your saved ticket. Each paid spin adds a sigil.')

    props.state = slotState(6, { ...tombState(6), funding: tombChargeFunding(),
      tickets: [{ id: ticketId, fundedWagerPoints: 2 }] }).gameFeatureState
    await render()
    expect(host.textContent).toContain('0 / 40 charge')
    expect(host.querySelector('.sealed-tomb__funded-stake')?.textContent).toContain('Next expedition stake R\u00a00,50')
  })

  it.each([
    [undefined, 'R\u00a02,50', 'R\u00a00,50', 'R\u00a01,50', 'R\u00a04,00', 'R\u00a08,00'],
    [6, 'R\u00a00,60', 'R\u00a00,12', 'R\u00a00,36', 'R\u00a00,96', 'R\u00a01,92'],
  ] as const)('uses each run or result’s reward unit at the minimum bet (%s cents)', async (rewardPointValueInCents, entry, room, rooms, finale, total) => {
    const unit = rewardPointValueInCents === undefined ? {} : { rewardPointValueInCents }
    const legacyRun = tombRun()
    props.state = slotState(7, { ...tombState(7), funding: tombChargeFunding(), activeRun: {
      ...legacyRun, ...unit, fundedWagerPoints: 2, keys: 1, torchesRemaining: 5, roomPoints: 2, bankedPoints: 12,
      path: [{ step: 1, kind: 'key', relic: null, awardPoints: 2 }],
    } }).gameFeatureState
    await render()
    expect(namedButton('Collect').textContent).toContain(rewardPointValueInCents === undefined ? 'R\u00a03,00' : 'R\u00a00,72')
    expect(host.querySelector('.sealed-tomb__receipt strong')?.textContent).toBe(`+${room}`)

    props.state = slotState(11, { ...tombState(11), funding: tombChargeFunding(), lastRun: {
      ...unit, id: legacyRun.id, fundedWagerPoints: 2, roomsOpened: 3, keys: 3,
      relics: legacyRun.relics, relicMultiplier: 1, basePoints: 10, roomPoints: 6, finalePoints: 16, payoutPoints: 32,
      reason: 'sarcophagus',
    } }).gameFeatureState
    await render()
    expect(host.querySelector('.sealed-tomb__completion > strong')?.textContent).toBe(total)
    expect([...host.querySelectorAll('.sealed-tomb__breakdown dd')].map(element => element.textContent)).toEqual([entry, rooms, finale])
  })

  it('previews the actual pyramid and requires a funded ticket before entry', async () => {
    await render()
    expect(host.querySelectorAll('.sealed-tomb__aperture')).toHaveLength(18)
    const preview = namedButton('View pyramid')
    expect(preview.getAttribute('aria-haspopup')).toBe('dialog')
    expect(host.querySelector('dialog')?.id).toBe(preview.getAttribute('aria-controls'))
    expect(namedButton('Enter the Sealed Tomb')).toBeUndefined()
    expect(host.querySelectorAll('.sealed-tomb__map button')).toHaveLength(0)
    props.state = slotState(8, { ...tombState(8), tickets: [{ id: ticketId, fundedWagerPoints: 12 }] }).gameFeatureState
    await render()
    await act(async () => namedButton('Enter the Sealed Tomb').click())
    expect(props.onAction).toHaveBeenCalledExactlyOnceWith({ action: 'enter', expectedRevision: 8 })
    expect(host.querySelector('[data-expedition-active]')).toBeNull()
  })

  it('places three real server-offered room choices inside the pyramid', async () => {
    props.state = slotState(4, { ...tombState(4), activeRun: tombRun() }).gameFeatureState
    await render()
    expect(host.querySelectorAll('.sealed-tomb__map button')).toHaveLength(3)
    expect(host.querySelectorAll('.sealed-tomb__floor')).toHaveLength(6)
    expect(namedButton('Open Sun relic').closest('[data-level]')?.getAttribute('data-level')).toBe('1')
    expect(host.querySelector('[data-expedition-active="true"]')).not.toBeNull()
    expect(host.textContent).toContain('Sun relic')
    expect(host.textContent).toContain('1× stake and a key')
    await act(async () => namedButton('Open Sun relic').click())
    expect(props.onAction).toHaveBeenCalledExactlyOnceWith({ action: 'open-room', expectedRevision: 4, choiceId: tombRun().choices[1].id })
    expect(host.textContent).toContain('6 / 6')
    expect(host.querySelectorAll('[data-visited]')).toHaveLength(0)
  })

  it('keeps a ticket saved while previously earned reel spins are being completed', async () => {
    props.state = { ...slotState(4, { ...tombState(4), tickets: [{ id: ticketId, fundedWagerPoints: 12 }] }).gameFeatureState,
      freeSpinsRemaining: 6, freeSpinWagerPoints: 12 }
    await render()
    expect(namedButton('Finish your earned reel spins first').disabled).toBe(true)
    await act(async () => namedButton('Finish your earned reel spins first').click())
    expect(props.onAction).not.toHaveBeenCalled()
  })

  it.each(['disabled', 'isSpinning', 'actionPending'] as const)('blocks room and collection actions while %s', async property => {
    props = { ...props, [property]: true, state: slotState(4, { ...tombState(4), activeRun: tombRun() }).gameFeatureState }
    await render()
    await act(async () => { namedButton('Open Golden hoard').click(); namedButton('Collect').click() })
    expect(props.onAction).not.toHaveBeenCalled()
    expect(namedButton('Open Golden hoard').disabled).toBe(true)
  })

  it('prevents duplicate room actions and shows confirmed progress only', async () => {
    let finish!: () => void
    props.onAction = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    props.state = slotState(4, { ...tombState(4), activeRun: tombRun() }).gameFeatureState
    await render()
    await act(async () => { namedButton('Open Hidden key').click(); namedButton('Open Hidden key').click() })
    expect(props.onAction).toHaveBeenCalledTimes(1)
    expect(host.textContent).toContain('0 / 3')
    props.state = slotState(5, { ...tombState(5), activeRun: { ...tombRun(), torchesRemaining: 5, keys: 1,
      roomPoints: 12, bankedPoints: 72, path: [{ step: 1, kind: 'key', relic: null, awardPoints: 12 }] } }).gameFeatureState
    await act(async () => finish())
    await render()
    expect(host.textContent).toContain('1 / 3')
    const revealed = host.querySelectorAll('[data-visited] .sealed-tomb__aperture img')
    expect(revealed).toHaveLength(1)
    expect(revealed[0].getAttribute('alt')).toBe('Level 1: Hidden key')
    expect(revealed[0].closest('[data-kind]')?.getAttribute('data-kind')).toBe('key')
    expect(namedButton('Open Hidden key').closest('[data-level]')?.getAttribute('data-level')).toBe('2')
    expect(host.textContent).toContain('Last discovery')
  })

  it('keeps the confirmed sixth reward in its doorway when the final torch settles the expedition', async () => {
    const run = tombRun()
    const state = slotState(9, { ...tombState(9), lastRun: {
      id: run.id, fundedWagerPoints: 12, roomsOpened: 6, keys: 0,
      relics: run.relics, relicMultiplier: 1, basePoints: 60, roomPoints: 156, finalePoints: 0,
      payoutPoints: 216, reason: 'torches',
    } })
    props.state = slotState(8, { ...tombState(8), activeRun: { ...run, torchesRemaining: 1,
      path: [1, 2, 3, 4, 5].map(step => ({ step, kind: 'coin', relic: null, awardPoints: 24 })),
      roomPoints: 120, bankedPoints: 180 } }).gameFeatureState
    props.onAction = vi.fn(async () => {
      props.state = state.gameFeatureState
      await render()
      return state
    })
    await render()
    await act(async () => namedButton('Open Golden hoard').click())
    expect(host.querySelector('[data-level="6"] [data-kind="coin"] .sealed-tomb__aperture img')?.getAttribute('alt'))
      .toBe('Level 6: Golden hoard')
    expect(host.querySelectorAll('[data-visited]')).toHaveLength(6)
    expect(namedButton('Return to the reels').disabled).toBe(false)
  })

  it('shows a failure without inventing a reward or consuming a torch', async () => {
    props.onAction = vi.fn(async () => { throw new Error('Connection interrupted') })
    props.state = slotState(4, { ...tombState(4), activeRun: tombRun() }).gameFeatureState
    await render()
    await act(async () => namedButton('Open Golden hoard').click())
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('Connection interrupted')
    expect(host.textContent).toContain('6 / 6')
    expect(host.querySelectorAll('[data-visited]')).toHaveLength(0)
  })

  it('retries a saved action exactly and blocks every new choice while it is pending', async () => {
    const pendingAction = { action: 'collect', expectedRevision: 4, choiceId: null } as const
    props.state = slotState(4, { ...tombState(4), activeRun: tombRun(), pendingAction }).gameFeatureState
    await render()
    expect(namedButton('Open Hidden key').disabled).toBe(true)
    await act(async () => namedButton('Resume saved action').click())
    expect(props.onAction).toHaveBeenCalledExactlyOnceWith(pendingAction)
  })

  it('places a pending entry retry before the pyramid instead of offering a second entry', async () => {
    const pendingAction = { action: 'enter', expectedRevision: 4, choiceId: null } as const
    props.state = slotState(4, {
      ...tombState(4), tickets: [{ id: ticketId, fundedWagerPoints: 12 }], pendingAction,
    }).gameFeatureState
    await render()
    const resume = namedButton('Resume saved action')
    expect(resume.compareDocumentPosition(host.querySelector('.sealed-tomb__map')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(namedButton('Enter the Sealed Tomb')).toBeUndefined()
    await act(async () => resume.click())
    expect(props.onAction).toHaveBeenCalledExactlyOnceWith(pendingAction)
  })

  it('replaces rooms with the unlocked sarcophagus and never supplies its prize locally', async () => {
    props.state = slotState(7, { ...tombState(7), activeRun: { ...tombRun(), keys: 3, torchesRemaining: 3,
      phase: 'finale', choices: [], roomPoints: 36, bankedPoints: 96,
      path: [1, 2, 3].map(step => ({ step, kind: 'key', relic: null, awardPoints: 12 })) } }).gameFeatureState
    await render()
    expect(host.querySelectorAll('.sealed-tomb__map button')).toHaveLength(0)
    expect(namedButton('Open the sarcophagus').disabled).toBe(false)
    await act(async () => namedButton('Open the sarcophagus').click())
    expect(props.onAction).toHaveBeenCalledExactlyOnceWith({ action: 'open-sarcophagus', expectedRevision: 7 })
    expect(host.querySelector('.sealed-tomb__completion')).toBeNull()
  })

  it('keeps a settled result visible until server-confirmed dismissal', async () => {
    props.state = slotState(9, { ...tombState(9), lastRun: { id: ticketId, fundedWagerPoints: 12, roomsOpened: 0,
      keys: 0, relics: { sun: 0, moon: 0, serpent: 0 }, relicMultiplier: 1,
      basePoints: 60, roomPoints: 0, finalePoints: 0, payoutPoints: 60, reason: 'collect' } }).gameFeatureState
    await render()
    expect(host.textContent).toContain('Expedition complete')
    await act(async () => namedButton('Return to the reels').click())
    expect(props.onAction).toHaveBeenCalledExactlyOnceWith({ action: 'dismiss', expectedRevision: 9 })
    expect(host.querySelector('[data-expedition-active="true"]')).not.toBeNull()
    props.state = slotState(10).gameFeatureState
    await render()
    expect(host.querySelector('[data-expedition-active]')).toBeNull()
    expect(host.querySelector('.sealed-tomb__completion')).toBeNull()
  })
})
