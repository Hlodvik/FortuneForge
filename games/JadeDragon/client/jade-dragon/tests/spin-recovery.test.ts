import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import gameHtml from '../index.html?raw'

const { callHost, finishSpin } = vi.hoisted(() => ({ callHost: vi.fn(), finishSpin: vi.fn() }))
vi.mock('../src/bridge.js', () => ({ callHost }))
vi.mock('../src/fit-viewport.js', () => ({}))
vi.mock('../src/living-art.js', () => ({ LivingArtwork: class { start() {} stop() {} } }))
vi.mock('../src/audio.js', () => ({ GameAudio: class { button() {} spin() {} land() {} win() {} special() {} } }))
vi.mock('../src/renderer.js', () => ({ JadeRenderer: class {
  speed = 1
  setGrid() {} startSpin() {} finishSpin = finishSpin; finishCascade() {}
  settleSpin() { return Promise.resolve() } celebrate() {}
} }))

const session = () => ({
  state: { freeSpinsRemaining: 0, freeSpinWagerPoints: null, specialPointsBalance: 0, sealCollections: [] },
  balanceCents: 10_000,
  rules: { symbols: [], wagering: { pointValueInCents: 25 } },
})
const spin = () => document.querySelector<HTMLButtonElement>('#spin')!
const message = () => document.querySelector('#message')!.textContent
const tick = () => new Promise(resolve => setTimeout(resolve, 0))
async function start() {
  await import('../src/main.js')
  await vi.waitFor(() => expect(spin().disabled).toBe(false))
}

beforeEach(() => {
  vi.resetModules(); callHost.mockReset(); finishSpin.mockReset()
  document.body.innerHTML = gameHtml
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
})
afterEach(() => { vi.unstubAllGlobals() })

describe('package-owned Jade spin recovery control', () => {
  it('allows a failed initial connection to be retried without starting a spin', async () => {
    callHost.mockRejectedValueOnce(Error('Connection unavailable')).mockResolvedValueOnce(session())
    await start()
    expect(spin().getAttribute('aria-label')).toBe('Recover saved spin')
    expect(document.querySelector<HTMLElement>('#loading')!.hidden).toBe(true)
    spin().click()
    await vi.waitFor(() => expect(spin().getAttribute('aria-label')).toBe('Spin reels'))
    expect(callHost.mock.calls.map(call => call[0])).toEqual(['init', 'init'])
  })

  it.each(['The game service did not respond.', 'Wait for the previous spin to finish.'])(
    'offers manual recovery after %s without requesting another spin', async error => {
      callHost.mockResolvedValueOnce(session()).mockRejectedValueOnce(Error(error)).mockResolvedValueOnce(session())
      await start()
      spin().click()
      await vi.waitFor(() => expect(spin().getAttribute('aria-label')).toBe('Recover saved spin'))
      expect(spin().disabled).toBe(false)
      expect(message()).toContain('No new spin starts automatically')
      expect(callHost.mock.calls.map(call => call[0])).toEqual(['init', 'spin'])

      spin().click()
      await vi.waitFor(() => expect(spin().getAttribute('aria-label')).toBe('Spin reels'))
      expect(spin().disabled).toBe(false)
      expect(callHost.mock.calls.map(call => call[0])).toEqual(['init', 'spin', 'init'])
      expect(message()).toContain('Press Spin when you are ready')
      await tick()
      expect(callHost).toHaveBeenCalledTimes(3)
    },
  )

  it('locks duplicate recovery input and remains recoverable after another failure', async () => {
    let rejectRecovery!: (error: Error) => void
    callHost.mockResolvedValueOnce(session()).mockRejectedValueOnce(Error('Lost reply')).mockImplementationOnce(
      () => new Promise((_resolve, reject) => { rejectRecovery = reject }),
    )
    await start(); spin().click()
    await vi.waitFor(() => expect(spin().getAttribute('aria-label')).toBe('Recover saved spin'))
    spin().click()
    expect(spin().disabled).toBe(true)
    expect(spin().getAttribute('aria-busy')).toBe('true')
    spin().click()
    expect(callHost).toHaveBeenCalledTimes(3)
    rejectRecovery(Error('Connection still unavailable'))
    await vi.waitFor(() => expect(spin().disabled).toBe(false))
    expect(spin().getAttribute('aria-label')).toBe('Recover saved spin')
    expect(message()).toContain('Press Recover to retry the saved operation')
    expect(callHost.mock.calls.filter(call => call[0] === 'spin')).toHaveLength(1)
  })

  it('never starts another spin when a recovery completes after leaving the page', async () => {
    let finishRecovery!: (value: ReturnType<typeof session>) => void
    callHost.mockResolvedValueOnce(session()).mockRejectedValueOnce(Error('Lost reply')).mockImplementationOnce(
      () => new Promise(resolve => { finishRecovery = resolve }),
    )
    await start(); spin().click()
    await vi.waitFor(() => expect(spin().getAttribute('aria-label')).toBe('Recover saved spin'))
    spin().click()
    window.dispatchEvent(new Event('pagehide'))
    finishRecovery(session())
    await vi.waitFor(() => expect(spin().getAttribute('aria-label')).toBe('Spin reels'))
    await tick()
    expect(callHost.mock.calls.map(call => call[0])).toEqual(['init', 'spin', 'init'])
  })
})
