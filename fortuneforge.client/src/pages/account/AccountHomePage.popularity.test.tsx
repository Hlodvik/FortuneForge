// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ visibleRoutes: [] as string[] }))

vi.mock('../../components/PlayerAccountMenus', () => ({ PlayerAccountMenus: () => <span>Account menu</span> }))
vi.mock('../../features/account/useAuthenticatedAccount', () => ({ useAuthenticatedAccount: () => ({
  account: { userId: 'popularity-player', playerName: 'Avery', role: 'player', balances: { slotsCredits: 100 } },
  error: null, isLoading: false, reload: vi.fn(),
}) }))
vi.mock('../../features/catalog/recentGameActivity', () => ({ useRecentGameActivity: () => ({
  games: [], isLoading: false, error: null, refresh: vi.fn(),
}) }))
vi.mock('../../features/catalog/catalogVisibility', () => ({ useCatalogueVisibility: () => ({
  loading: false, error: '', isVisible: (route: string) => state.visibleRoutes.includes(route),
}) }))

import { HomePage } from './AccountHomePage'

let host: HTMLDivElement
let root: Root
const popularityResponse = (games: { id: string; route: string; playCount: number }[]) => ({
  ok: true,
  json: async () => ({
    metric: 'recorded-plays', trackingStartedAtUtc: '2026-12-08T12:00:00Z',
    games,
  }),
}) as Response
const popularity = (blackjack: number, mines: number) => popularityResponse([
  { id: 'blackjack', route: '/cards/blackjack', playCount: blackjack },
  { id: 'mines', route: '/games/mines', playCount: mines },
  { id: 'craps', route: '/games/craps', playCount: 3 },
  { id: 'baccarat', route: '/games/baccarat', playCount: 1000 },
])
const routes = () => [...host.querySelectorAll<HTMLAnchorElement>('.home-lobby__game-card')].map(link => link.getAttribute('href'))

beforeEach(() => {
  state.visibleRoutes = ['/cards/blackjack', '/games/mines', '/games/craps']
  vi.useFakeTimers()
  vi.stubEnv('VITE_GAME_ACTIVITY_API_ENABLED', undefined)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  window.history.replaceState(null, '', '/home')
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('home categories with server activity', () => {
  it('loads without an activity build flag and reorders visible games when the most-played game changes', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(popularity(10, 20)).mockResolvedValueOnce(popularity(30, 25))
    vi.stubGlobal('fetch', fetchMock)
    await act(async () => root.render(<HomePage />))

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/api/catalog/popularity', expect.objectContaining({ cache: 'no-store' }))
    expect(host.querySelector('.home-lobby__filters [aria-pressed="true"]')?.textContent).toBe('Popular')
    expect(routes()).toEqual(['/games/mines', '/cards/blackjack', '/games/craps'])

    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(routes()).toEqual(['/cards/blackjack', '/games/mines', '/games/craps'])
    expect(host.querySelector('a[href="/games/baccarat"]')).toBeNull()
  })

  it('keeps the last recorded ranking when a refresh fails and restores live ranking on retry', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(popularity(10, 20))
      .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(popularity(30, 25))
    vi.stubGlobal('fetch', fetchMock)
    await act(async () => root.render(<HomePage />))
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })

    expect(routes()).toEqual(['/games/mines', '/cards/blackjack', '/games/craps'])
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Popular order couldn’t be refreshed.')

    const retry = [...host.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Try again')!
    await act(async () => retry.click())

    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(routes()).toEqual(['/cards/blackjack', '/games/mines', '/games/craps'])
    expect(host.textContent).not.toContain('Popular order couldn’t be refreshed.')
  })

  it.each([
    { category: 'Slots', first: ['wukong-journey-to-the-west', '/slots/wukong'], second: ['neon-nights', '/slots/neon-nights'],
      hidden: ['rainbow-realm', '/slots/rainbow-realm'], outside: ['blackjack', '/cards/blackjack'] },
    { category: 'Card games', first: ['blackjack', '/cards/blackjack'], second: ['hearts', '/cards/hearts'],
      hidden: ['texas-holdem', '/cards/texas-holdem'], outside: ['mines', '/games/mines'] },
    { category: 'Table games', first: ['craps', '/games/craps'], second: ['baccarat', '/games/baccarat'],
      hidden: ['roulette', '/games/roulette'], outside: ['blackjack', '/cards/blackjack'] },
    { category: 'Other games', first: ['mines', '/games/mines'], second: ['keno', '/games/keno'],
      hidden: ['2048', '/games/2048'], outside: ['blackjack', '/cards/blackjack'] },
  ])('updates most-played order within $category while retaining its filter', async ({ category, first, second, hidden, outside }) => {
    state.visibleRoutes = [first[1]!, second[1]!, outside[1]!]
    const counts = (firstCount: number, secondCount: number) => popularityResponse([
      { id: first[0]!, route: first[1]!, playCount: firstCount },
      { id: second[0]!, route: second[1]!, playCount: secondCount },
      { id: hidden[0]!, route: hidden[1]!, playCount: 1000 },
      { id: outside[0]!, route: outside[1]!, playCount: 2000 },
    ])
    const fetchMock = vi.fn().mockResolvedValueOnce(counts(10, 20)).mockResolvedValueOnce(counts(30, 25))
    vi.stubGlobal('fetch', fetchMock)
    await act(async () => root.render(<HomePage />))
    const filter = [...host.querySelectorAll<HTMLButtonElement>('.home-lobby__filters button')].find(button => button.textContent === category)!
    await act(async () => filter.click())

    expect(routes()).toEqual([second[1], first[1]])
    expect(host.querySelector('.home-lobby__filters [aria-pressed="true"]')?.textContent).toBe(category)
    expect(host.querySelector('.home-lobby__game-grid')?.getAttribute('aria-label')).toBe(category)

    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(routes()).toEqual([first[1], second[1]])
    expect(host.querySelector('.home-lobby__filters [aria-pressed="true"]')?.textContent).toBe(category)
    expect(host.querySelector('.home-lobby__game-grid')?.getAttribute('aria-label')).toBe(category)
    expect(host.querySelector(`a[href="${hidden[1]}"]`)).toBeNull()
    expect(host.querySelector(`a[href="${outside[1]}"]`)).toBeNull()
  })
})
