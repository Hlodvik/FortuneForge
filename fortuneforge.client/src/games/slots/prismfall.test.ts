import { describe, expect, it } from 'vitest'
import { getCataloguePresentationArt } from '../../features/catalog/cataloguePresentationArt'
import { isGameUnderMaintenance } from '../../features/catalog/gameMaintenance'
import { resolveGameLoadingEntry } from '../../features/game-loading/gameLoadingRegistry'
import { findSlotGameByServerId } from './catalog'
import { findSlotRouteMetadata } from './routeMetadata'
import { findSlotRoute, findSlotRouteByServerId } from './routeRegistry'

const path = '/slots/ocean-odyssey'
const serverGameId = 'ocean-odyssey-v1'

describe('Prismfall on the retained Ocean Odyssey route', () => {
  it('mounts a native package on the existing runtime identity', async () => {
    const route = findSlotRoute(path)!
    expect(route).toBe(findSlotRouteByServerId(serverGameId))
    expect(route).toMatchObject({ title: 'Prismfall', demoPath: null, serverGameIds: [serverGameId] })
    expect(isGameUnderMaintenance(route)).toBe(false)
    const manifest = await route.load()
    expect(manifest).toMatchObject({
      id: route.id, clientKind: 'native', routes: { play: path, demo: null },
      catalog: { title: route.title }, experience: { serverGameId },
    })
    expect(manifest.experience).not.toHaveProperty('sounds')
    const bundled = await import('../../app/routes/PrismfallBundled')
    expect(bundled.default).toBeTypeOf('function')
  })

  it('uses the same title and artwork on the paid card and loading screen', () => {
    const art = getCataloguePresentationArt(path)!
    expect(art).toMatchObject({ width: 768, height: 384 })
    expect(findSlotGameByServerId(serverGameId)).toMatchObject({
      title: 'Prismfall', image: art.src, playHref: path, demoHref: null,
    })
    expect(resolveGameLoadingEntry(path)).toMatchObject({ title: 'Prismfall', routes: [path], image: art.src })
  })

  it('does not expose the retired demo URL', () => {
    const demo = `${path}/demo`
    expect(findSlotRoute(demo)).toBeNull()
    expect(findSlotRouteMetadata(demo)).toBeNull()
    expect(resolveGameLoadingEntry(demo)).toBeUndefined()
    expect(getCataloguePresentationArt(demo)).toBeUndefined()
  })
})
