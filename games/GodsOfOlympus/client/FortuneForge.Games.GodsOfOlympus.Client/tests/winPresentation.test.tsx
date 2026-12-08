import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { OlympusCelebrationDialog, OlympusCountUp, formatOlympusCents, olympusWinCelebration } from '../src/OlympusWinPresentation'
import { OlympusPowerEffect } from '../src/OlympusPowerEffect'

const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock('@fortuneforge/slot-client-core', async actual => ({ ...await actual<typeof import('@fortuneforge/slot-client-core')>(), usePrefersReducedMotion: () => motion.reduced }))
vi.mock('../src/OlympusReferenceAura', () => ({ OlympusReferenceAura: () => null }))
let root: Root, host: HTMLDivElement, time: number, serial: number
let frames: Map<number, FrameRequestCallback>
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  motion.reduced = false; time = 0; serial = 0; frames = new Map()
  vi.spyOn(performance, 'now').mockImplementation(() => time)
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { const id = ++serial; frames.set(id, callback); return id })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const tick = (milliseconds: number) => act(() => { time += milliseconds; const batch = [...frames.values()]; frames.clear(); batch.forEach(callback => callback(time)) })
const visibleNumber = () => host.querySelector('.olympus-count-up > [aria-hidden]')!.textContent

it.each(['zeus','poseidon','hades'] as const)('presents %s power targets and elemental effects without a god figure', god => {
  act(() => root.render(<OlympusPowerEffect god={god} positions={[{reel:1,row:2},{reel:4,row:3}]} columns={6} rows={5} instant={false} />))
  expect(host.querySelector(`[data-god="${god}"]`)).not.toBeNull()
  expect(host.querySelectorAll('.olympus-power__target')).toHaveLength(2)
  expect(host.querySelectorAll('.olympus-power__trails path')).toHaveLength(2)
  expect(host.querySelector('img')).toBeNull()
})

it('presents the server-awarded bonus with the reference heading and no streak or particle canvas', () => {
  motion.reduced = true
  act(() => root.render(<OlympusCelebrationDialog celebration={{ title: 'CONGRATULATIONS!', text: 'YOU HAVE WON', spins: 8 }} onClose={() => {}} />))
  expect(host.querySelector('.olympus-congratulations')).not.toBeNull()
  expect(host.querySelector('.olympus-celebration__message')!.textContent).toBe('YOU HAVE WON')
  expect(visibleNumber()).toBe('8')
  expect(host.querySelector('.olympus-celebration__counter small')!.textContent).toBe('FREE SPINS')
  expect(host.querySelector('canvas')).toBeNull()
})

it('counts up toward the exact settled cents and cancels unfinished frames when unmounted', () => {
  const done = vi.fn()
  act(() => root.render(<OlympusCountUp value={12345} duration={1000} format={formatOlympusCents} onComplete={done} />))
  expect(visibleNumber()).toBe(formatOlympusCents(0))
  tick(250); const partial = visibleNumber()
  expect(partial).not.toBe(formatOlympusCents(0)); expect(partial).not.toBe(formatOlympusCents(12345))
  tick(750); expect(visibleNumber()).toBe(formatOlympusCents(12345)); expect(done).toHaveBeenCalledOnce()
  act(() => root.render(<OlympusCountUp value={20000} duration={1000} />))
  expect(frames.size).toBe(1)
  act(() => root.render(null)); expect(frames.size).toBe(0)
})

it('reveals the final award on the first skip and closes only on Continue', () => {
  const close = vi.fn()
  act(() => root.render(<OlympusCelebrationDialog celebration={{ title: 'BIG WIN', text: '8× your wager', points: 96, tier: 'big' }} onClose={close} />))
  expect(host.querySelector('h2')!.textContent).toBe('NICE!')
  expect(host.textContent).not.toContain('8× your wager')
  expect(host.querySelector('.olympus-celebration__frame')).not.toBeNull()
  tick(500); expect(visibleNumber()).not.toBe(formatOlympusCents(2400))
  const button = host.querySelector('button')!
  expect(button.getAttribute('aria-label')).toBe('Skip count-up')
  act(() => button.click())
  expect(visibleNumber()).toBe(formatOlympusCents(2400)); expect(button.getAttribute('aria-label')).toBe('Continue')
  expect(close).not.toHaveBeenCalled(); expect(frames.size).toBe(0)
  act(() => button.click()); expect(close).toHaveBeenCalledOnce()
})

it('shows the exact award immediately for reduced motion without scheduling animation', () => {
  motion.reduced = true
  act(() => root.render(<OlympusCelebrationDialog celebration={{title: 'MEGA WIN', text: '25× your wager', points: 300, tier: 'mega'}} onClose={() => {}} />))
  expect(visibleNumber()).toBe(formatOlympusCents(7500))
  expect(host.querySelector('button')!.getAttribute('aria-label')).toBe('Continue')
  expect(frames.size).toBe(0)
})

it('escalates the reference headings with the count and skips to the final tier without changing the settled prize', () => {
  const tier = vi.fn()
  act(() => root.render(<OlympusCelebrationDialog celebration={olympusWinCelebration(1200, 12)} onClose={() => {}} onTierChange={tier} />))
  expect(host.querySelector('h2')!.textContent).toBe('NICE!')
  tick(500)
  expect(host.querySelector('h2')!.textContent).toBe('SENSATIONAL!')
  tick(1500)
  expect(host.querySelector('h2')!.textContent).toBe('SUPERB!')
  act(() => host.querySelector('button')!.click())
  expect(host.querySelector('h2')!.textContent).toBe('MEGA!')
  expect(visibleNumber()).toBe(formatOlympusCents(30000))
  expect(tier.mock.calls.map(call => call[0])).toEqual(['big', 'mega', 'legendary', 'ultimate'])
  expect(frames.size).toBe(0)
})

it('does not turn a Skip press into Continue when the count finishes before release', () => {
  const close = vi.fn()
  act(() => root.render(<OlympusCelebrationDialog celebration={{title: 'The Council awakens', text: 'Choose a patron.', spins: 15}} onClose={close} />))
  const button = host.querySelector('button')!
  act(() => button.dispatchEvent(new Event('pointerdown', { bubbles: true })))
  tick(1000)
  expect(button.getAttribute('aria-label')).toBe('Continue')
  act(() => button.click()); expect(close).not.toHaveBeenCalled()
  act(() => button.click()); expect(close).toHaveBeenCalledOnce()
})

it('stops the count-up sound on skip and when a celebration is removed', () => {
  const sound = vi.fn()
  const celebration = { title: 'BIG WIN', text: '8× your wager', points: 96, tier: 'big' as const }
  act(() => root.render(<OlympusCelebrationDialog celebration={celebration} onClose={() => {}} onCountingChange={sound} />))
  expect(sound.mock.calls).toEqual([[true]])
  act(() => host.querySelector('button')!.click())
  expect(sound.mock.calls).toEqual([[true], [false]])
  act(() => root.render(null))
  expect(sound.mock.calls).toHaveLength(2)
  act(() => root.render(<OlympusCelebrationDialog celebration={celebration} onClose={() => {}} onCountingChange={sound} />))
  act(() => root.render(null))
  expect(sound.mock.calls.slice(-2)).toEqual([[true], [false]])
})
