import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { OlympusReel } from '../src/OlympusReel'

it('marks server-selected power cells without presenting them as winning symbols', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div'); document.body.append(host)
  const root = createRoot(host)
  const selected = new Set(['0:0', '0:2'])
  const render = (phase: string) => act(() => root.render(<OlympusReel column={['2','3','4','5','6']}
    index={0} phase={phase} cleared={selected} drops={[]} step={0} instant onLand={() => {}} />))
  try {
    render('power')
    expect(host.querySelectorAll('.gods-tumble__cell--power')).toHaveLength(2)
    expect(host.querySelectorAll('.slot-symbol--winner')).toHaveLength(0)
    render('win')
    expect(host.querySelectorAll('.gods-tumble__cell--power')).toHaveLength(0)
    expect(host.querySelectorAll('.slot-symbol--winner')).toHaveLength(2)
  } finally { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals() }
})

it('lands from the live rolling position, retains outgoing symbols and cancels stale callbacks', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div'); document.body.append(host)
  const root = createRoot(host)
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'animate')
  const computed = window.getComputedStyle.bind(window)
  let liveTransform = 'none'
  const motions: { frames: Keyframe[]; animation: { cancel: ReturnType<typeof vi.fn>; onfinish: (() => void) | null } }[] = []
  Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: (frames: Keyframe[]) => {
    const animation = { cancel: vi.fn(() => { liveTransform = 'none' }), onfinish: null }
    motions.push({ frames, animation })
    return animation
  } })
  vi.spyOn(window, 'getComputedStyle').mockImplementation(element => {
    const style = computed(element)
    return element.classList.contains('olympus-reel__strip')
      ? new Proxy(style, { get: (target, key) => key === 'transform' ? liveTransform : Reflect.get(target, key) })
      : style
  })
  const landed = vi.fn(), previous = ['2', '3', '4', '5', '6'], incoming = ['7', '8', 'A', 'J', '2']
  const render = (phase: string, column: string[], instant = false) => act(() => root.render(<OlympusReel column={column}
    index={0} phase={phase} cleared={new Set()} drops={[]} step={0} instant={instant} onLand={landed} />))
  try {
    render('spin', previous)
    liveTransform = 'matrix(1, 0, 0, 1, 0, -420)'
    render('land', incoming)
    expect(motions[0].animation.cancel).toHaveBeenCalledOnce()
    expect(motions[1].frames[0].transform).toBe('matrix(1, 0, 0, 1, 0, -420)')
    const cells = [...host.querySelectorAll('[data-symbol]')].map(element => element.getAttribute('data-symbol'))
    expect(cells.slice(0, 5)).toEqual(incoming)
    expect(cells.slice(5)).toEqual([...previous, ...previous])
    expect(host.querySelectorAll('.gods-tumble__cell[aria-hidden=true]')).toHaveLength(10)
    act(() => motions[1].animation.onfinish?.())
    expect(landed).toHaveBeenCalledOnce()
    expect(host.querySelectorAll('.olympus-symbol--landed')).toHaveLength(5)
    landed.mockClear()
    render('land', incoming, true)
    expect(motions[1].animation.cancel).toHaveBeenCalledOnce()
    motions[1].animation.onfinish?.()
    expect(landed).not.toHaveBeenCalled()
    expect(host.querySelectorAll('.olympus-symbol--landed')).toHaveLength(0)
    expect((host.querySelector('.olympus-reel__strip') as HTMLElement).style.transform).toBe('translateY(0)')
  } finally {
    act(() => root.unmount()); host.remove()
    if (original) Object.defineProperty(HTMLElement.prototype, 'animate', original)
    else Reflect.deleteProperty(HTMLElement.prototype, 'animate')
    vi.restoreAllMocks(); vi.unstubAllGlobals()
  }
})
