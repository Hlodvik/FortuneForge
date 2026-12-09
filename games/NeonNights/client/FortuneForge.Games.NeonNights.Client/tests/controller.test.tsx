import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { useNeonNights, type NeonNightsController } from '../src/useNeonNights'
import { NeonNightsView } from '../src/NeonNightsView'
import { neonCurrentMathVersion, neonJackpot, neonJackpotLabel, neonLegacyMathVersion } from '../src/mathRules'
import { NeonRequestError } from '../src/api'
import { neonBaseMusic, neonCarMusicCueId } from '../src/audio'
import { emptyNeonState } from '../src/roundState'
import { NEON_CAR_SYMBOL_SET_ID, NEON_DISCO_SYMBOL_SET_ID, NEON_GAME_ID, type NeonCarRespinOffer, type NeonCarRespinResult, type NeonNitroChoice, type NeonSpinResult } from '../src/types'

const mocks = vi.hoisted(() => ({ state: vi.fn(), spin: vi.fn(), respin: vi.fn(), chooseNitro: vi.fn(), dismissRespin: vi.fn(),
  availability: vi.fn(), pendingSpin: vi.fn(), resumeSpin: vi.fn(), startSyncedLoop: vi.fn(), stopLoop: vi.fn(), noop: vi.fn() }))
vi.mock('../src/api.js', async importOriginal => ({ ...await importOriginal<typeof import('../src/api')>(),
  createNeonApi: () => ({ state: mocks.state, spin: mocks.spin, respin: mocks.respin, chooseNitro: mocks.chooseNitro, dismissRespin: mocks.dismissRespin,
    availability: mocks.availability, pendingSpin: mocks.pendingSpin, resumeSpin: mocks.resumeSpin }) }))
vi.mock('@fortuneforge/slot-client-core', async importOriginal => ({ ...await importOriginal<typeof import('@fortuneforge/slot-client-core')>(),
  usePrefersReducedMotion: () => true,
  useSlotAudio: () => ({ preferences: { mode: 'all', volume: 50 }, getLoopPlaybackSeconds: mocks.noop,
    preloadLoop: mocks.noop, startLoop: mocks.noop, startSyncedLoop: mocks.startSyncedLoop,
    stopLoop: mocks.stopLoop, playCue: mocks.noop, stopResultCues: mocks.noop,
    setVolume: mocks.noop, toggleMuted: mocks.noop, toggleResultsOnly: mocks.noop }),
}))
const account = { userId: 'neon-test', role: 'admin', balances: { slotsCredits: 20 } }
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks() })

it('restores an old final respin guide and refreshes current rules after dismissing it', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); return null }
  mocks.state.mockResolvedValueOnce({ ...emptyNeonState, mathVersion: neonCurrentMathVersion,
    neonCarRespinOffer: { ...finishedCarOffer, mathVersion: neonLegacyMathVersion } })
    .mockResolvedValueOnce({ ...emptyNeonState, mathVersion: neonCurrentMathVersion })
  mocks.dismissRespin.mockResolvedValueOnce(undefined)
  try {
    await act(async () => root.render(<Harness />))
    expect(c.guideMathVersion).toBe(neonLegacyMathVersion)
    expect(c.roundSummary).not.toBeNull()
    await act(async () => c.dismissRoundSummary())
    expect(mocks.dismissRespin).toHaveBeenCalledWith(finishedCarOffer.spinId)
    expect(mocks.state).toHaveBeenCalledTimes(2)
    expect(c.guideMathVersion).toBe(neonCurrentMathVersion)
  } finally { act(() => root.unmount()) }
})

it('keeps legacy Car result guides until the summary closes, then selects the next math', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); return null }
  mocks.state.mockResolvedValueOnce({ ...emptyNeonState, mathVersion: neonLegacyMathVersion,
    freeSpinsRemaining: 1, freeSpinWagerPoints: 300, freeSpinFeatureMode: 'car-rows' })
  const result: NeonSpinResult = { ...emptyNeonState, mathVersion: neonLegacyMathVersion,
    nextMathVersion: neonCurrentMathVersion, spinId: 'final-legacy-car', gameId: NEON_GAME_ID,
    symbolSetId: NEON_CAR_SYMBOL_SET_ID, wagerPoints: 300, pointValueInCents: 1,
    reels: Array.from({ length: 5 }, () => ['2', '4', '5', '7', 'SEAL_SYNC', 'SEAL_ROWS', 'SEAL_PAW']),
    isFreeSpin: true, freeSpinsAwarded: 0, slotsCreditsBalance: 17, payout: { totalPoints: 0, paylines: [] },
    bananaBonusPoints: 0, neonArcade: { featureGamesEnabled: true, bonusSymbolCount: 0, activators: [] } }
  mocks.spin.mockResolvedValueOnce(result)
  try {
    await act(async () => root.render(<Harness />))
    expect(c.guideMathVersion).toBe(neonLegacyMathVersion)
    await act(async () => { c.handleSpinButtonClick(); await vi.runAllTimersAsync() })
    expect(c.state.mathVersion).toBe(neonCurrentMathVersion)
    expect(c.roundSummary).not.toBeNull()
    expect(c.guideMathVersion).toBe(neonLegacyMathVersion)
    await act(async () => c.dismissRoundSummary())
    expect(c.guideMathVersion).toBe(neonCurrentMathVersion)
  } finally { act(() => root.unmount()) }
})

it('presents a settled full-board jackpot as one award and highlights every symbol without a line path', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  const root = createRoot(container)
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); return <NeonNightsView controller={c} /> }
  const amount = 300 * neonJackpot.multiplier
  const positions = Array.from({ length: 5 }, (_, reel) => Array.from({ length: 4 }, (_, row) => ({ reel, row }))).flat()
  const result: NeonSpinResult = { ...emptyNeonState, mathVersion: neonCurrentMathVersion,
    nextMathVersion: neonCurrentMathVersion, spinId: 'jackpot-presentation', gameId: NEON_GAME_ID,
    symbolSetId: 'neon-arcade-symbols-v3', wagerPoints: 300, pointValueInCents: 1,
    reels: Array.from({ length: 5 }, () => Array.from({ length: 4 }, () => 'BANANA')),
    isFreeSpin: false, freeSpinsAwarded: 0, slotsCreditsBalance: 17 + amount / 100,
    bananaBonusPoints: amount, neonArcade: { featureGamesEnabled: true, bonusSymbolCount: 0, activators: [] },
    payout: { totalPoints: amount, paylines: [{ paylineId: neonJackpot.awardId, amountPoints: amount,
      matches: [{ amountPoints: amount, match: { positions } }] }] } }
  mocks.state.mockResolvedValueOnce({ ...emptyNeonState, mathVersion: neonCurrentMathVersion })
  mocks.spin.mockResolvedValueOnce(result)
  try {
    await act(async () => root.render(<Harness />))
    expect(container.querySelector('[aria-label="Admin Special Plays triggers"]')).toBeNull()
    act(() => c.setIsSettingsOpen(true))
    expect(document.querySelector('[aria-label="Settings sections"]')).not.toBeNull()
    expect(document.body.textContent).not.toContain('Activate Special Plays')
    expect(document.querySelector('[aria-label="Trigger Sports car Special Plays"]')).toBeNull()
    expect(document.querySelector('[aria-label="Trigger Disco ball Special Plays"]')).toBeNull()
    act(() => c.setIsSettingsOpen(false))
    await act(async () => { c.handleSpinButtonClick(); await vi.runAllTimersAsync() })
    expect(container.textContent).toContain(neonJackpotLabel)
    expect(container.querySelectorAll('.slot-symbol--winner')).toHaveLength(20)
    expect(container.querySelector('.neon-winning-paylines')).toBeNull()
    expect(container.querySelector('[aria-label="Full-board jackpot award"]')?.textContent).toBe('+R45,000.00')
    expect(c.balance).toBe(result.slotsCreditsBalance)
  } finally { act(() => root.unmount()) }
})

it('recovers the saved transaction on load and displays the current signed balance', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); return null }
  const result: NeonSpinResult = {
    ...emptyNeonState, spinId: 'recovered-spin', gameId: NEON_GAME_ID, symbolSetId: 'neon-arcade-symbols-v3',
    wagerPoints: 300, pointValueInCents: 1, reels: Array.from({ length: 5 }, () => ['2', '4', '5', '7']),
    isFreeSpin: false, freeSpinsAwarded: 0, slotsCreditsBalance: 17, payout: { totalPoints: 0, paylines: [] },
    bananaBonusPoints: 0, neonArcade: { featureGamesEnabled: true, bonusSymbolCount: 0, activators: [] },
  }
  mocks.state.mockResolvedValueOnce(emptyNeonState).mockResolvedValueOnce({ ...emptyNeonState, slotsCreditsBalance: 21 })
  mocks.pendingSpin.mockReturnValueOnce({ operationId: 'saved-neon-spin-key', wagerPoints: 300, useFreeSpin: false, useSpecialBoost: false })
  mocks.resumeSpin.mockResolvedValueOnce(result)
  try {
    await act(async () => root.render(<Harness />))
    expect(mocks.resumeSpin).toHaveBeenCalledTimes(1)
    expect(mocks.spin).not.toHaveBeenCalled()
    expect(c.displayedReels).toEqual(result.reels)
    expect(c.balance).toBe(21)
  } finally { act(() => root.unmount()) }
})

it('adds the drum layer after four completed base spins', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const visibility = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const root = createRoot(document.createElement('div'))
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); return null }
  const result: NeonSpinResult = {
    ...emptyNeonState, spinId: 'base-result', gameId: NEON_GAME_ID, symbolSetId: 'neon-arcade-symbols-v3',
    wagerPoints: 300, pointValueInCents: 1, reels: Array.from({ length: 5 }, () => ['2', '4', '5', '7']),
    isFreeSpin: false, freeSpinsAwarded: 0, slotsCreditsBalance: null, payout: { totalPoints: 0, paylines: [] },
    bananaBonusPoints: 0, neonArcade: { featureGamesEnabled: true, bonusSymbolCount: 0, activators: [] },
  }
  mocks.state.mockResolvedValueOnce(emptyNeonState)
  mocks.spin.mockRejectedValueOnce(new Error('Connection dropped'))
  for (let spin = 0; spin < 4; spin++) mocks.spin.mockResolvedValueOnce(result)
  try {
    await act(async () => root.render(<Harness />))
    for (let attempt = 0; attempt < 4; attempt++) {
      await act(async () => { c.handleSpinButtonClick(); await vi.runAllTimersAsync() })
      expect(mocks.startSyncedLoop).not.toHaveBeenCalled()
    }
    await act(async () => { c.handleSpinButtonClick(); await vi.runAllTimersAsync() })
    expect(mocks.startSyncedLoop).toHaveBeenCalledExactlyOnceWith(neonBaseMusic.drumCueId, neonBaseMusic.cueId, neonBaseMusic.barSeconds)
  } finally {
    act(() => root.unmount())
    visibility.mockRestore()
  }
})

it('recovers the authoritative locked wager after an awarded-round conflict', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); return null }
  mocks.state.mockResolvedValueOnce(emptyNeonState).mockResolvedValueOnce({ ...emptyNeonState, freeSpinsRemaining: 7, freeSpinWagerPoints: 150 })
  mocks.spin.mockRejectedValueOnce(new NeonRequestError('Play your awarded spins first.', 409, { code: 'free-spins-required' }))
  try {
    await act(async () => root.render(<Harness />))
    await act(async () => c.handleSpinButtonClick())
    expect(mocks.spin).toHaveBeenCalledWith(expect.objectContaining({ wagerPoints: 300, useFreeSpin: false }), false)
    expect(mocks.state).toHaveBeenCalledTimes(2)
    expect(c.state.freeSpinsRemaining).toBe(7)
    expect(c.activeWager).toBe(1.5)
    expect(c.balance).toBe(20)
    expect(c.spinError).toBeNull()
  } finally { act(() => root.unmount()) }
})
it('recovers the Disco triggering wager from another tab before any retry', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); return null }
  mocks.state.mockResolvedValueOnce(emptyNeonState).mockResolvedValueOnce({ ...emptyNeonState,
    neonDiscoSpinsRemaining: 12, neonDiscoWagerPoints: 150 })
  mocks.spin.mockRejectedValueOnce(new NeonRequestError('Disco wager is locked.', 409, { code: 'neon-disco-wager-locked' }))
  try {
    await act(async () => root.render(<Harness />))
    await act(async () => c.handleSpinButtonClick())
    expect(mocks.state).toHaveBeenCalledTimes(2)
    expect(c.activeWager).toBe(1.5)
    expect(c.state.neonDiscoSpinsRemaining).toBe(12)
    expect(c.balance).toBe(20)
    expect(c.spinError).toBeNull()
    act(() => c.selectWager(0))
    expect(c.activeWager).toBe(1.5)
    expect(c.selectedWagerPoints).toBe(300)
    expect(c.spinError).toContain('locked')
  } finally { act(() => root.unmount()) }
})

it('Car Plays expand the cabinet and wait for a manual spin', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const visibility = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const root = createRoot(document.createElement('div'))
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); return null }
  mocks.state.mockResolvedValueOnce(emptyNeonState)
  mocks.spin.mockResolvedValueOnce({ ...emptyNeonState, freeSpinsRemaining: 7, freeSpinWagerPoints: 50, freeSpinFeatureMode: 'car-rows',
    spinId: 'naturally-awarded-car', gameId: NEON_GAME_ID, symbolSetId: 'neon-arcade-symbols-v3',
    wagerPoints: 50, pointValueInCents: 1, isFreeSpin: false, freeSpinsAwarded: 7, slotsCreditsBalance: 19.5,
    reels: [['6', '4', '5', '7'], ...Array.from({ length: 4 }, () => ['2', '4', '5', '7'])],
    payout: { totalPoints: 0, paylines: [] }, bananaBonusPoints: 0,
    neonArcade: { featureGamesEnabled: true, bonusSymbolCount: 0,
      activators: [{ kind: 'car', symbolId: '6', positions: [{ reel: 0, row: 0 }] }] } })
  try {
    await act(async () => root.render(<Harness />))
    act(() => c.selectWager(0))
    await act(async () => { c.handleSpinButtonClick(); await vi.runAllTimersAsync() })
    expect(c.specialIntro?.symbol).toBe('6')
    expect(c.carCabinetExpanded).toBe(false)
    expect(mocks.noop).not.toHaveBeenCalledWith('arcade-expansion')
    act(() => { c.finishSpecialIntro('6') })
    expect(c.arcadeExpanding).toBe(true)
    expect(c.carCabinetExpanded).toBe(true)
    expect(c.displayedReels.every(reel => reel.length === 7)).toBe(true)
    expect(mocks.noop).toHaveBeenCalledWith(neonCarMusicCueId)
    expect(mocks.noop).toHaveBeenCalledWith('arcade-expansion')
    act(() => { vi.advanceTimersByTime(3499) })
    expect(c.arcadeExpanding).toBe(true)
    act(() => { vi.advanceTimersByTime(1) })
    expect(c.arcadeExpanding).toBe(false)
    expect(c.specialActive).toBe(true)
    act(() => { vi.advanceTimersByTime(6000) })
    expect(c.state.freeSpinsRemaining).toBe(7)
    expect(mocks.spin).toHaveBeenCalledTimes(1)
  } finally { act(() => root.unmount()); visibility.mockRestore() }
})

const finishedCarOffer: NeonCarRespinOffer = {
  spinId: 'car-respin-test', eligibleReels: [1, 3], roundWinPoints: 350,
  reels: Array.from({ length: 5 }, () => ['2', '4', '5', '7', '2', '4', '5']),
}

it('keeps the Car cabinet and soundtrack active while the final respin settles its Nitro choice', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const visibility = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const root = createRoot(document.createElement('div'))
  const activeRenders: boolean[] = []
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); activeRenders.push(c.specialActive); return null }
  const initialReels = finishedCarOffer.reels.map(reel => [...reel])
  initialReels[3][2] = 'NITRO'
  initialReels[4][1] = 'NITRO'
  const nitro = { trigger: { reel: 3, row: 2 }, secondNitro: { reel: 4, row: 1 }, eligibleReel: 4, initialReels }
  const choice: NeonNitroChoice = {
    sourceKind: 'car-respin', spinId: finishedCarOffer.spinId, reelIndex: 4, roundWinPoints: 350,
    wagerPoints: 50, freeSpinsRemaining: 0, initialReels, eligibleReels: [0, 1, 2, 3, 4],
    neonNitroWild: { ...nitro, expandedReel: null, requiresChoice: true },
  }
  const reels = initialReels.map((reel, index) => index === 1 ? reel.map(() => 'ACE' as const) : reel)
  const result: NeonCarRespinResult = {
    sourceSpinId: choice.spinId, reelIndex: choice.reelIndex, stopIndex: 13, initialReels, reels,
    neonNitroWild: { ...nitro, expandedReel: 1 }, originalPayoutPoints: 0, improvementPoints: 65,
    payout: { totalPoints: 65, paylines: [] }, slotsCreditsBalance: 20.65, alreadyApplied: false,
  }
  mocks.state.mockResolvedValueOnce({ ...emptyNeonState, pendingNeonNitroChoice: choice })
  mocks.chooseNitro.mockResolvedValueOnce(result)
  try {
    await act(async () => root.render(<Harness />))
    expect(c.carCabinetExpanded).toBe(true)
    activeRenders.length = 0
    mocks.stopLoop.mockClear()
    mocks.noop.mockClear()
    await act(async () => c.chooseNitroReel(1))
    expect(activeRenders).not.toContain(false)
    expect(mocks.stopLoop).not.toHaveBeenCalledWith(neonCarMusicCueId)
    expect(mocks.noop).not.toHaveBeenCalledWith(neonCarMusicCueId)
    expect(c.roundSummary?.totalRand).toBe(4.15)
    await act(async () => c.dismissRoundSummary())
    expect(c.specialActive).toBe(false)
    expect(mocks.stopLoop).toHaveBeenCalledWith(neonCarMusicCueId)
  } finally {
    act(() => root.unmount())
    visibility.mockRestore()
  }
})

it.each(['landed', 'reloaded', 'reserved', 'reserved and reloaded'] as const)('holds a %s final Car spin until the required Nitro reel is settled', async mode => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); return null }
  const initialReels = finishedCarOffer.reels.map(reel => [...reel])
  initialReels[3][2] = 'NITRO'
  initialReels[4][1] = 'NITRO'
  const evidence = { trigger: { reel: 3, row: 2 }, secondNitro: { reel: 4, row: 1 }, eligibleReel: 4, initialReels }
  const justLanded = mode === 'landed' || mode === 'reserved'
  const reserved = mode.startsWith('reserved')
  const choice: NeonNitroChoice = {
    sourceKind: 'spin', spinId: 'nitro-final-spin', wagerPoints: 50, freeSpinsRemaining: 0,
    ...(reserved ? { walletBalanceAfterWagerCents: 1950, selectedReel: justLanded ? null : 1 } : {}),
    initialReels, eligibleReels: [0, 1, 2, 3, 4], neonNitroWild: { ...evidence, expandedReel: null, requiresChoice: true },
  }
  const reels = initialReels.map((reel, index) => index === 1 ? reel.map(() => 'ACE' as const) : reel)
  const settled: NeonSpinResult = {
    ...emptyNeonState, spinId: choice.spinId, gameId: NEON_GAME_ID, symbolSetId: NEON_CAR_SYMBOL_SET_ID,
    wagerPoints: 50, pointValueInCents: 1, reels, isFreeSpin: true, freeSpinsAwarded: 0,
    slotsCreditsBalance: 22, payout: { totalPoints: 250, paylines: [] }, bananaBonusPoints: 0,
    neonCarRoundWinPoints: 900, neonDiscoSpinsRemaining: 12, neonDiscoWagerPoints: 700,
    neonArcade: { featureGamesEnabled: true, bonusSymbolCount: 0, activators: [] },
    neonNitroWild: { ...evidence, expandedReel: 1 },
  }
  const starting = { ...emptyNeonState, freeSpinsRemaining: 1, freeSpinWagerPoints: 50, freeSpinFeatureMode: 'car-rows',
    neonDiscoSpinsRemaining: 12, neonDiscoWagerPoints: 700 }
  mocks.state.mockResolvedValueOnce(justLanded ? starting : { ...starting, pendingNeonNitroChoice: choice,
    slotsCreditsBalance: reserved ? 19.75 : undefined })
  if (justLanded) mocks.spin.mockResolvedValueOnce({ pendingNeonNitroChoice: choice })
  mocks.chooseNitro.mockRejectedValueOnce(new TypeError('Connection dropped')).mockResolvedValueOnce(settled)
  try {
    await act(async () => root.render(<Harness />))
    if (justLanded) await act(async () => c.handleSpinButtonClick())
    expect(c.nitroChoice).toEqual(choice)
    expect(c.displayedReels).toEqual(initialReels)
    expect(c.balance).toBe(reserved ? justLanded ? 19.5 : 19.75 : 20)
    if (reserved && !justLanded) expect(c.nitroChoiceReels).toEqual([1])
    expect(c.roundSummary).toBeNull()
    await act(async () => c.handleSpinButtonClick())
    expect(mocks.spin).toHaveBeenCalledTimes(justLanded ? 1 : 0)
    await act(async () => c.chooseNitroReel(1))
    expect(c.nitroChoiceReels).toEqual([1])
    await act(async () => c.chooseNitroReel(2))
    expect(mocks.chooseNitro).toHaveBeenCalledTimes(1)
    await act(async () => c.chooseNitroReel(1))
    expect(mocks.chooseNitro.mock.calls).toEqual([[choice, 1], [choice, 1]])
    expect(c.nitroChoice).toBeNull()
    expect(c.displayedReels).toEqual(reels)
    expect(c.balance).toBe(22)
    expect(c.roundSummary).toEqual({ totalRand: 9, mode: 'car-rows' })
    expect(c.state.neonDiscoWagerPoints).toBe(700)
    await act(async () => c.dismissRoundSummary())
    expect(c.discoActive).toBe(true)
    expect(c.activeWager).toBe(7)
  } finally { act(() => root.unmount()) }
})

it('restores a finished Car round and retries only the same free respin without another wager', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); return null }
  const offer = finishedCarOffer
  const changedReels = offer.reels.map((reel, index) => index === 1 ? [...reel.slice(0, 6), 'ACE' as const] : reel)
  const result: NeonCarRespinResult = {
    sourceSpinId: offer.spinId, reelIndex: 1, stopIndex: 13, initialReels: changedReels, reels: changedReels,
    payout: { totalPoints: 100, paylines: [] }, originalPayoutPoints: 35, improvementPoints: 65,
    slotsCreditsBalance: 20.65, alreadyApplied: true,
  }
  mocks.state.mockResolvedValueOnce({ ...emptyNeonState, neonCarRespinOffer: offer })
    .mockResolvedValueOnce({ ...emptyNeonState, neonCarRespinOffer: offer })
  mocks.respin.mockRejectedValueOnce(new TypeError('Connection dropped')).mockResolvedValueOnce(result)
  try {
    await act(async () => root.render(<Harness />))
    expect(c.roundSummary).toEqual({ totalRand: 3.5, mode: 'car-rows' })
    expect(c.displayedReels).toEqual(offer.reels)
    expect(c.respinSelecting).toBe(true)
    await act(async () => c.chooseRespinReel(0))
    expect(mocks.respin).not.toHaveBeenCalled()
    await act(async () => c.chooseRespinReel(1))
    expect(c.respinReels).toEqual([1])
    expect(c.balance).toBe(20)
    await act(async () => c.chooseRespinReel(3))
    expect(mocks.respin).toHaveBeenCalledTimes(1)
    await act(async () => c.chooseRespinReel(1))
    expect(mocks.respin.mock.calls).toEqual([[offer, 1], [offer, 1]])
    expect(c.balance).toBe(20.65)
    expect(c.roundSummary?.totalRand).toBe(4.15)
    expect(c.displayedReels).toEqual(changedReels)
    expect(c.canChooseRespin).toBe(false)
    expect(mocks.spin).not.toHaveBeenCalled()
    await act(async () => c.dismissRoundSummary())
    expect(mocks.dismissRespin).not.toHaveBeenCalled()
    expect(c.roundSummary).toBeNull()
  } finally { act(() => root.unmount()) }
})

it('offers only Continue on an all-locked board and dismisses its finished-round offer', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); return null }
  const offer = { ...finishedCarOffer, eligibleReels: [] }
  mocks.state.mockResolvedValueOnce({ ...emptyNeonState, neonCarRespinOffer: offer })
  try {
    await act(async () => root.render(<Harness />))
    expect(c.canChooseRespin).toBe(false)
    await act(async () => c.dismissRoundSummary())
    expect(mocks.dismissRespin).toHaveBeenCalledWith(offer.spinId)
    expect(c.roundSummary).toBeNull()
  } finally { act(() => root.unmount()) }
})

it('retains the server round total after reloading a Car round whose free respin was used', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); return null }
  mocks.state.mockResolvedValueOnce({ ...emptyNeonState, freeSpinsRemaining: 1, freeSpinWagerPoints: 50,
    freeSpinFeatureMode: 'car-rows', neonCarRoundWinPoints: 650 })
  const result: NeonSpinResult = {
    ...emptyNeonState, spinId: 'last-car-spin', gameId: NEON_GAME_ID, symbolSetId: NEON_CAR_SYMBOL_SET_ID,
    wagerPoints: 50, pointValueInCents: 1, reels: finishedCarOffer.reels, isFreeSpin: true, freeSpinsAwarded: 0,
    slotsCreditsBalance: 20, payout: { totalPoints: 50, paylines: [] }, bananaBonusPoints: 0,
    neonArcade: { featureGamesEnabled: true, bonusSymbolCount: 0, activators: [] },
  }
  mocks.spin.mockResolvedValueOnce(result)
  try {
    await act(async () => root.render(<Harness />))
    expect(c.roundSummary).toBeNull()
    await act(async () => c.handleSpinButtonClick())
    expect(c.roundSummary).toEqual({ totalRand: 7, mode: 'car-rows' })
    expect(c.carCabinetExpanded).toBe(true)
    await act(async () => c.dismissRoundSummary())
    expect(c.carCabinetExpanded).toBe(false)
  } finally { act(() => root.unmount()) }
})

it('restores the Disco wager and subtotal, charges that wager, then unlocks after the final tally', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  let c!: NeonNightsController
  function Harness() { c = useNeonNights({ account }); return null }
  mocks.state.mockResolvedValueOnce({ ...emptyNeonState, neonDiscoSpinsRemaining: 2, neonDiscoWagerPoints: 150, neonDiscoRoundWinPoints: 650 })
  const reels = Array.from({ length: 5 }, () => ['2', '4', '5', '7'] as const)
    .map(reel => [...reel])
  const result: NeonSpinResult = {
    ...emptyNeonState, spinId: 'last-disco-spin', gameId: NEON_GAME_ID, symbolSetId: NEON_DISCO_SYMBOL_SET_ID,
    wagerPoints: 150, pointValueInCents: 1, reels, isFreeSpin: false, freeSpinsAwarded: 0,
    slotsCreditsBalance: 17, payout: { totalPoints: 0, paylines: [] }, bananaBonusPoints: 0,
    neonArcade: { featureGamesEnabled: true, bonusSymbolCount: 0, activators: [] },
    neonDiscoCascade: { initialReels: reels, steps: [], totalPoints: 0 },
    neonDiscoRoundWinPoints: 650,
  }
  mocks.spin.mockResolvedValueOnce({ ...result, spinId: 'next-disco-spin', slotsCreditsBalance: 18.5, neonDiscoSpinsRemaining: 1, neonDiscoWagerPoints: 150 })
    .mockResolvedValueOnce(result)
  try {
    await act(async () => root.render(<Harness />))
    expect(c.discoActive).toBe(true)
    expect(c.roundWinnings).toBe(6.5)
    expect(c.activeWager).toBe(1.5)
    act(() => c.selectWager(0))
    expect(c.selectedWagerPoints).toBe(300)
    await act(async () => { c.handleSpinButtonClick(); await vi.runAllTimersAsync() })
    expect(c.roundSummary).toBeNull()
    expect(c.state.neonDiscoWagerPoints).toBe(150)
    expect(c.activeWager).toBe(1.5)
    await act(async () => { c.handleSpinButtonClick(); await vi.runAllTimersAsync() })
    expect(mocks.spin).toHaveBeenCalledWith(expect.objectContaining({ wagerPoints: 150, useFreeSpin: false }), false)
    expect(c.balance).toBe(17)
    expect(c.roundSummary).toEqual({ totalRand: 6.5, mode: 'neon-disco' })
    expect(c.roundWinnings).toBe(6.5)
    await act(async () => c.dismissRoundSummary())
    expect(c.roundWinnings).toBe(0)
    expect(c.state.neonDiscoWagerPoints).toBeNull()
    act(() => c.selectWager(0))
    expect(c.activeWager).toBe(.5)
  } finally { act(() => root.unmount()) }
})
