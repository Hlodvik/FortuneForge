import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createSession, type Transport } from './api.js'
import { activeRules, matchesWager, version, type Rules, type State } from './contract.js'
import { expansionTime, winSequence } from './effects.js'
import { initialFrame, landingTime, liftTime, stopDelay, type Frame } from './Reels.js'

export const credits = (points: number, rules: Rules) => points * rules.pointValueInCents / 100
export const money = (amount: number) => 'R' + amount.toLocaleString('en-US', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
})

const startingBetCredits = 5

function betLevels(r: Rules) {
  const values = new Set([r.minimumWagerPoints, r.maximumWagerPoints])
  for (let power = r.wagerIncrementPoints; power < r.maximumWagerPoints; power *= 10) {
    for (const factor of [1, 2, 3, 4, 5]) {
      if (matchesWager(r, factor * power)) values.add(factor * power)
    }
  }
  return [...values].sort((a, b) => a - b)
}

function friendlyError(error: unknown) {
  return error instanceof Error ? error.message : 'Please reconnect to check your balance.'
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export function useRound(accountId: string, transport: Transport, onSpinStateChange?: (busy: boolean) => void) {
  const api = useMemo(() => createSession(accountId, transport), [accountId, transport])
  const [state, setState] = useState<State>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [fast, setFast] = useState(false)
  const [remaining, setRemaining] = useState(0)
  const [frame, setFrame] = useState<Frame>(initialFrame)
  const [selectedBet, setSelectedBet] = useState(startingBetCredits)
  const [win, setWin] = useState(0)
  const [multiple, setMultiple] = useState(0)
  const [notice, setNotice] = useState('')
  const locked = useRef(false)
  const active = useRef(false)
  const rules = state && activeRules(state)
  const bets = useMemo(() => rules ? betLevels(rules) : [], [rules])
  const betIndex = rules ? Math.max(0, bets.findIndex(points => credits(points, rules) === selectedBet)) : 0
  const pending = state?.pendingOperation
  const carry = !!state?.freeSpinsRemaining
  const carriedWager = carry ? state?.freeSpinWagerPoints : undefined
  const wager = pending?.wagerPoints ?? carriedWager ?? bets[betIndex] ?? 0
  const needsReview = !pending && carry && !!rules && wager < rules.minimumWagerPoints
  const balance = state?.slotsCreditsBalance
  const bet = rules ? credits(wager, rules) : 0
  const blocked = needsReview || (!pending && !carry && balance !== undefined && balance < bet)
  const stop = useCallback(() => setRemaining(0), [])

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (locked.current) return
    setError('')
    setNotice('')
    setState(undefined)
    try {
      const next = await api.load(signal)
      if (active.current && !signal?.aborted) setState(next)
    } catch (e) {
      if (active.current && !signal?.aborted) setError(friendlyError(e))
    }
  }, [api])

  useEffect(() => {
    active.current = true
    const controller = new AbortController()
    void refresh(controller.signal)
    const onHidden = () => { if (document.hidden) stop() }
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      controller.abort()
      active.current = false
      document.removeEventListener('visibilitychange', onHidden)
    }
  }, [refresh, stop])
  useEffect(() => {
    onSpinStateChange?.(busy)
    if (busy) return () => onSpinStateChange?.(false)
  }, [busy, onSpinStateChange])

  const spin = useCallback(async () => {
    if (locked.current || !state || !rules || blocked || document.hidden) return
    locked.current = true
    setBusy(true)
    setError('')
    setNotice('')
    setWin(0)
    setMultiple(0)
    const quick = fast || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const animateStart = async () => {
      if (carry || (pending && !pending.engineVersion)) return
      setFrame(previous => ({ phase: 'lift', step: previous.step, held: previous.held, fast: quick }))
      await wait(liftTime(quick))
      if (!active.current || !locked.current) return
      setFrame({ phase: 'rolling', held: [], fast: quick })
      await wait(quick ? 200 : 340)
    }
    try {
      const [reply] = await Promise.all([api.submit(state, wager).then(receipt => ({ receipt }), error => ({ error })), animateStart()])
      if ('error' in reply) throw reply.error
      const { result, acknowledge } = reply.receipt
      if (!active.current) return
      let total = 0
      for (const [index, step] of result.steps.entries()) {
        const held = step.held
        if (index) {
          setNotice('Respin ' + index)
          setFrame({ phase: 'rolling', held, fast: quick })
          await wait(quick ? 300 : 700)
        }
        if (!active.current) return
        const frame = { step, held, fast: quick }
        setFrame({ ...frame, phase: 'landing' })
        await wait((4 - held.length) * stopDelay(quick) + landingTime(quick))
        if (!active.current) return
        if (step.expanded.length) {
          setNotice('Expanding wild')
          setFrame({ ...frame, phase: 'expand' })
          await wait(expansionTime(quick))
        }
        if (!active.current) return
        total += credits(step.awardPoints, rules)
        setWin(total)
        setNotice('')
        if (step.wins.length) {
          const sequence = winSequence(step, rules, quick)
          setFrame({ ...frame, phase: 'award', sequence })
          await wait(sequence.duration)
          if (!active.current) return
        }
        setFrame({ ...frame, phase: 'show' })
        if (step.expanded.length) await wait(quick ? 225 : 510)
      }
      if (!active.current) return
      setWin(result.awardPoints * result.pointValueInCents / 100)
      setMultiple(result.awardPoints / result.wagerPoints)
      if (!result.steps.length || (pending && pending.engineVersion !== version)) setFrame(initialFrame)
      setState({ ...state, slotsCreditsBalance: result.slotsCreditsBalance, pendingOperation: null })
      acknowledge()
      if (!result.steps.length || pending) {
        setState(await api.load())
        if (!result.steps.length) setNotice('Ocean Odyssey round settled')
      }
      if (result.awardPoints >= 10 * result.wagerPoints) await wait(quick ? 900 : 1900)
      setRemaining(n => Math.max(0, n - 1))
    } catch (e) {
      if (!active.current) return
      stop()
      setNotice('')
      setFrame(initialFrame)
      setError(friendlyError(e))
      try { setState(await api.load()) } catch { setState(undefined) }
    } finally {
      locked.current = false
      if (active.current) setBusy(false)
    }
  }, [api, blocked, carry, fast, pending, rules, state, stop, wager])

  useEffect(() => {
    if (!remaining || busy) return
    if (blocked || pending || carry || !state || error) return stop()
    const timer = setTimeout(() => void spin(), win ? (fast ? 420 : 850) : 400)
    return () => clearTimeout(timer)
  }, [blocked, busy, carry, error, fast, pending, remaining, spin, state, stop, win])

  return {
    rules, balance, bet, betIndex, bets, wager, win, remaining, fast, busy, frame,
    pending, carry, carriedWager, needsReview, multiple, blocked, error, notice, stop, spin, refresh, setFast, setRemaining,
    changeBet(index: number) { setError(''); if (rules) setSelectedBet(credits(bets[index], rules)) },
  }
}
