// Edited: 2026-11-18T14:45:30-06:00 | Computer: Vinnabok
// Edited: 2026-11-18T16:27:57-06:00 | Computer: Vinnabok
import { existsSync } from 'node:fs'
import { createElement, createRef } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { NEON_NIGHTS_SLOT_GAME as STANDALONE_NEON_NIGHTS_SLOT_GAME } from '@fortuneforge/games-neon-nights/manifest'
import { getCataloguePresentationArt } from '../../features/catalog/cataloguePresentationArt'
import { WinHelpDialog } from '../../features/slots/WinHelpDialog'
import { describeSpinOutcome } from '../../features/slots/presentation/spinPresentation'
import { GODS_TUMBLE_SYMBOLS } from '@fortuneforge/games-gods-of-olympus/tumble'
import { GODS_OF_OLYMPUS_SOUNDS } from '@fortuneforge/games-gods-of-olympus/sounds'
import { WUKONG_FEATURE_SYMBOL_IDS } from '@fortuneforge/games-wukong'
import { getSlotSymbolValueLabel, slotPointsToRand } from '../../features/slots/slotPagePresentation'
import { getSlotAnimationSymbolIds } from '../../features/slots/config/symbolSets'
import {
  loadAllSlotGameManifests,
  SECOND_WAVE_SLOT_GAME_IDS,
  SLOT_ROUTE_DEFINITIONS,
} from '.'
import { SLOT_GAME_CATALOG } from './catalog'
import { createSlotExperienceRouteMap, isLegacySlotGameManifest, isNativeSlotGameManifest, type SlotGameManifest } from './shared/slotGameManifest'

const ALL_SLOT_GAME_MANIFESTS = await loadAllSlotGameManifests()
const LEGACY_SLOT_GAME_MANIFESTS = ALL_SLOT_GAME_MANIFESTS.filter(isLegacySlotGameManifest)
const NATIVE_SLOT_GAME_MANIFESTS = ALL_SLOT_GAME_MANIFESTS.filter(isNativeSlotGameManifest)
const STANDALONE_SLOT_GAME_IDS = new Set(['dragon-hoard', 'gold-foundry', 'neon-nights', 'high-noon-fortune'])

function requireGame(id: string): SlotGameManifest {
  const game = LEGACY_SLOT_GAME_MANIFESTS.find((candidate) => candidate.id === id)
  if (!game) throw new Error(`Missing test game '${id}'.`)
  return game
}

function decodeSymbolImage(image: string | undefined): string {
  const source = image ?? ''
  const base64Svg = /^data:image\/svg\+xml;base64,(.+)$/.exec(source)
  return base64Svg ? Buffer.from(base64Svg[1], 'base64').toString('utf8') : decodeURIComponent(source)
}

const WUKONG_SLOT_GAME = requireGame('wukong-journey-to-the-west')
const RAINBOW_REALM_SLOT_GAME = requireGame('rainbow-realm')
const PIRATES_FORTUNE_SLOT_GAME = requireGame('pirates-fortune')
const GODS_OF_OLYMPUS_SLOT_GAME = requireGame('gods-of-olympus')
const REEL_RICHES_SLOT_GAME = requireGame('reel-riches')
const HIGH_NOON_FORTUNE_SLOT_GAME = requireGame('high-noon-fortune')
const ROYAL_DRAW_SLOT_GAME = requireGame('royal-draw')
const ARCANE_ARCHIVES_SLOT_GAME = requireGame('arcane-archives')
const PHARAOHS_ASCENT_SLOT_GAME = requireGame('pharaohs-ascent')
const GOLD_FOUNDRY_SLOT_GAME = requireGame('gold-foundry')
const CROOKED_ROAD_SLOT_GAME = requireGame('crooked-road')
const ROBOT_REVOLUTION_SLOT_GAME = requireGame('robot-revolution')
const PHANTOM_MANOR_SLOT_GAME = requireGame('phantom-manor')
const OCEAN_ODYSSEY_SLOT_GAME = requireGame('ocean-odyssey')
const DRAGON_HOARD_SLOT_GAME = requireGame('dragon-hoard')
const CANDY_CARNIVAL_SLOT_GAME = requireGame('candy-carnival')
const NEON_NIGHTS_SLOT_GAME = requireGame('neon-nights')
const NORDIC_LEGENDS_SLOT_GAME = requireGame('nordic-legends')
const SECOND_WAVE_SLOT_GAMES = SECOND_WAVE_SLOT_GAME_IDS.map(requireGame)
const REEL_SYMBOL_CATALOG_GAME_IDS = [
  'gold-foundry',
  'rainbow-realm',
  'reel-riches',
  ...SECOND_WAVE_SLOT_GAME_IDS.filter(id => id !== 'neon-nights' && id !== 'crooked-road'),
] as const
function expectDefinedSymbol(gameId: string, symbol: string) {
  const game = LEGACY_SLOT_GAME_MANIFESTS.find((candidate) => candidate.id === gameId)
  expect(game, `missing game ${gameId}`).toBeDefined()
  expect(game?.experience.symbols.definitions[symbol], `${gameId} is missing ${symbol}`).toBeDefined()
}

describe('slot game manifests', () => {
  it('maps every lightweight route definition to exactly one matching manifest loader', async () => {
    expect(SLOT_ROUTE_DEFINITIONS).toHaveLength(19)
    for (const route of SLOT_ROUTE_DEFINITIONS) {
      const game = await route.load()
      expect(game.id).toBe(route.id)
      expect(game.catalog.title).toBe(route.title)
      expect(game.catalog.shortTitle).toBe(route.shortTitle)
      expect(game.routes.play).toBe(route.playPath)
      expect(game.routes.demo).toBe(route.demoPath)
      expect(game.experience.shellBackdrop).toBe(route.shellBackdrop)
      expect(route.serverGameIds).toContain(isNativeSlotGameManifest(game)
        ? game.experience.serverGameId : game.experience.rules.gameId)
    }
  })

  it('retains native package metadata without inventing legacy gameplay descriptors', () => {
    expect(ALL_SLOT_GAME_MANIFESTS).toHaveLength(19)
    expect(NATIVE_SLOT_GAME_MANIFESTS.map(game => game.id)).toEqual(['cipher-protocol'])
    expect(LEGACY_SLOT_GAME_MANIFESTS).toHaveLength(18)
    const legacyRoutes = createSlotExperienceRouteMap(LEGACY_SLOT_GAME_MANIFESTS)
    for (const game of NATIVE_SLOT_GAME_MANIFESTS) {
      expect(game.clientKind).toBe('native')
      expect(isLegacySlotGameManifest(game)).toBe(false)
      expect(game.experience.id).toMatch(/-experience-v\d+$/)
      expect(game.experience.serverGameId).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      expect(Object.keys(game.experience).sort()).toEqual(['id', 'serverGameId', 'shellBackdrop'])
      for (const route of [game.routes.play, game.routes.demo]) {
        if (route !== null) expect(legacyRoutes).not.toHaveProperty(route)
      }
    }
  })

  it('uses the standalone Neon manifest and the independently embedded Jade Dragon package', () => {
    expect(NEON_NIGHTS_SLOT_GAME).toBe(STANDALONE_NEON_NIGHTS_SLOT_GAME)
    expect(NEON_NIGHTS_SLOT_GAME.routes).toEqual({ play: '/slots/neon-nights', demo: '/slots/neon-nights/demo' })
    expect(NEON_NIGHTS_SLOT_GAME.experience.rules.gameId).toBe('neon-nights-v1')
    expect(NEON_NIGHTS_SLOT_GAME.experience.symbols.serverSymbolSetId).toBe('neon-arcade-symbols-v3')
    expect(NEON_NIGHTS_SLOT_GAME.catalog).toMatchObject({ id: 'neon-nights', title: 'Neon Nights' })
    expect(NEON_NIGHTS_SLOT_GAME.catalog.image).toBe(NEON_NIGHTS_SLOT_GAME.experience.symbols.definitions['7']?.image)
    expect(SLOT_GAME_CATALOG.find(game => game.id === 'neon-nights')?.image).toMatch(/neon-nights-title-v1\.webp$/)
    expect(SLOT_GAME_CATALOG).toHaveLength(20)
    expect(SLOT_GAME_CATALOG.find(game => game.id === 'empty-slots-game')).toMatchObject({
      title: 'Jade Dragon: The Golden Pearl', shortTitle: 'Jade Dragon',
      playHref: '/slots/jade-dragon', demoHref: '/slots/jade-dragon',
      serverGameIds: ['empty-slots-v1'],
    })
    expect(SLOT_GAME_CATALOG.find(game => game.id === 'empty-slots-game')?.image).toMatch(/jade-dragon-title-v1\.webp$/)
    expect(LEGACY_SLOT_GAME_MANIFESTS.some(game => game.id === 'empty-slots-game' || game.id === 'jungle-jackpot')).toBe(false)
  })

  it('keeps game, catalog, experience, and route identifiers unique', () => {
    const gameIds = ALL_SLOT_GAME_MANIFESTS.map((game) => game.id)
    const catalogIds = ALL_SLOT_GAME_MANIFESTS.map((game) => game.catalog.id)
    const experienceIds = ALL_SLOT_GAME_MANIFESTS.map((game) => game.experience.id)
    const serverGameIds = ALL_SLOT_GAME_MANIFESTS.map((game) => isNativeSlotGameManifest(game)
      ? game.experience.serverGameId : game.experience.rules.gameId)
    const serverSymbolSetIds = LEGACY_SLOT_GAME_MANIFESTS.map((game) =>
      game.experience.symbols.serverSymbolSetId ?? game.experience.symbols.id)
    const paylineCounts = LEGACY_SLOT_GAME_MANIFESTS.map((game) => game.experience.help.paylineCount)
    const routes = ALL_SLOT_GAME_MANIFESTS.flatMap((game) =>
      [game.routes.play, game.routes.demo].filter((route): route is string => route !== null),
    )

    expect(new Set(gameIds).size).toBe(gameIds.length)
    expect(new Set(catalogIds).size).toBe(catalogIds.length)
    expect(new Set(experienceIds).size).toBe(experienceIds.length)
    expect(new Set(serverGameIds).size).toBe(serverGameIds.length)
    expect(serverSymbolSetIds).toEqual(LEGACY_SLOT_GAME_MANIFESTS.map(game =>
      game.id === 'dragon-hoard' ? 'midnight-vault-symbols-v1'
        : game.id === 'arcane-archives' ? 'arcane-archives-payline-symbols-v2'
        : game.id === 'gold-foundry' ? 'gold-foundry-symbols-v1'
        : game.id === 'neon-nights' ? 'neon-arcade-symbols-v3'
        : game.id === 'crooked-road' ? 'crooked-road-v1-symbols'
        : game.id === 'robot-revolution' ? 'fifth-sun-symbols-v2'
        : game.id === 'high-noon-fortune' ? 'frontier-fortune-symbols-v1'
        : game.id === 'rainbow-realm' ? 'rainbow-realm-symbols-v1' : 'classic-symbols-v3'))
    expect(GODS_TUMBLE_SYMBOLS).toContain('8')
    expect(GODS_OF_OLYMPUS_SLOT_GAME.experience.symbols.definitions['8']?.label).toBe('Olympian sapphire')
    for (const game of LEGACY_SLOT_GAME_MANIFESTS.filter(candidate => candidate.id !== 'dragon-hoard' && candidate.id !== 'gods-of-olympus')) {
      expect(game.experience.symbols.definitions['8'], game.id).toBeUndefined()
      expect(game.experience.rules.initialReels.flat(), game.id).not.toContain('8')
    }
    expect([...paylineCounts].sort((left, right) => left - right)).toEqual([
      10, 14, 16, 19, 20, ...Array(13).fill(23),
    ])
    for (const game of LEGACY_SLOT_GAME_MANIFESTS) {
      const patternIds = game.experience.help.paylinePatternIds ??
        Array.from({ length: game.experience.help.paylineCount }, (_, index) => index + 1)
      expect(patternIds).toHaveLength(game.experience.help.paylineCount)
      expect(new Set(patternIds).size).toBe(patternIds.length)
      expect(patternIds.every((id) => id >= 1 && id <= 23)).toBe(true)
    }
    expect(new Set(routes).size).toBe(routes.length)
    expect(createSlotExperienceRouteMap(LEGACY_SLOT_GAME_MANIFESTS)).toHaveProperty('/slots/wukong/demo')
    expect(createSlotExperienceRouteMap(LEGACY_SLOT_GAME_MANIFESTS)).not.toHaveProperty('/slots/pirates-fortune/demo')
    expect(createSlotExperienceRouteMap(LEGACY_SLOT_GAME_MANIFESTS)).not.toHaveProperty('/slots/gods-of-olympus/demo')
    expect(createSlotExperienceRouteMap(LEGACY_SLOT_GAME_MANIFESTS)).toHaveProperty('/slots/reel-riches/demo')
    expect(createSlotExperienceRouteMap(LEGACY_SLOT_GAME_MANIFESTS)).toHaveProperty('/slots/frontier-fortune')
    expect(createSlotExperienceRouteMap(LEGACY_SLOT_GAME_MANIFESTS)).not.toHaveProperty('/slots/frontier-fortune/demo')
    expect(createSlotExperienceRouteMap(LEGACY_SLOT_GAME_MANIFESTS)).toHaveProperty('/slots/royal-draw/demo')
    expect(createSlotExperienceRouteMap(LEGACY_SLOT_GAME_MANIFESTS)).toHaveProperty('/slots/arcane-archives/demo')
    expect(createSlotExperienceRouteMap(LEGACY_SLOT_GAME_MANIFESTS)).toHaveProperty('/slots/pharaohs-ascent')
    expect(createSlotExperienceRouteMap(LEGACY_SLOT_GAME_MANIFESTS)).not.toHaveProperty('/slots/pharaohs-ascent/demo')
    expect(createSlotExperienceRouteMap(LEGACY_SLOT_GAME_MANIFESTS)).not.toHaveProperty('/slots/pharaohs-ascent/demo')
    expect(createSlotExperienceRouteMap(LEGACY_SLOT_GAME_MANIFESTS)).toHaveProperty('/slots/gold-foundry/demo')
  })

  it('registers three shared showcase games with distinct collectors', () => {
    const themedGames = [
      [GODS_OF_OLYMPUS_SLOT_GAME, null, 'divine-offering', 28],
      [REEL_RICHES_SLOT_GAME, 'fishing net', 'tackle-creel', 40],
      [ROYAL_DRAW_SLOT_GAME, 'dealer chip tray', 'chip-stack', 24],
    ] as const

    for (const [game, actorName, presentation, collectionTarget] of themedGames) {
      expect(game.routes.play).not.toBeNull()
      if (actorName) expect(game.experience.features.moneyGrab?.actorName).toContain(actorName)
      else expect(game.experience.features.moneyGrab).toBeUndefined()
      expect(game.experience.features.collections?.presentation).toBe(presentation)
      expect(game.experience.features.collections?.entries).toHaveLength(4)
      expect(game.experience.features.collections?.entries.every(
        (collection) => collection.requiredCount === collectionTarget,
      )).toBe(true)
      expect(game.experience.help.extraSections).toHaveLength(2)
      expect(game.experience.symbols.guideEntries.some(entry => entry.symbol === 'BOLT')).toBe(Boolean(game.experience.features.energy))
      expect(game.experience.symbols.guideEntries.some(entry => entry.symbol === 'PAW')).toBe(Boolean(game.experience.features.moneyGrab))
      for (const symbol of WUKONG_FEATURE_SYMBOL_IDS) {
        expect(game.experience.symbols.definitions[symbol]).toBeDefined()
      }
    }
  })

  it('registers Frontier Fortune as a native paid-only western with its own twelve-symbol contract', () => {
    const { routes, catalog, experience } = HIGH_NOON_FORTUNE_SLOT_GAME
    expect(routes).toEqual({ play: '/slots/frontier-fortune', demo: null })
    expect(catalog).toMatchObject({ id: 'high-noon-fortune', title: 'Frontier Fortune' })
    expect(experience.rules.gameId).toBe('high-noon-fortune-v1')
    expect(experience.symbols.serverSymbolSetId).toBe('frontier-fortune-symbols-v1')
    expect(experience.help.paylineCount).toBe(20)
    expect(experience.help.freeGames).toBeUndefined()
    expect(experience.features).toEqual({})
    expect(experience.rules.initialReels).toHaveLength(5)
    expect(experience.rules.initialReels.every(column => column.length === 3)).toBe(true)
    expect(Object.keys(experience.symbols.definitions).sort()).toEqual([
      'J', 'Q', 'K', 'A', 'SPUR', 'HAT', 'POUCH', 'REVOLVER', 'BADGE', 'BAR', 'WILD', 'WANTED',
    ].sort())
    expect(experience.symbols.definitions.J?.label).toBe('Jack of clubs')
    expect(experience.symbols.definitions.Q?.label).toBe('Queen of hearts')
    expect(experience.symbols.definitions.K?.label).toBe('King of diamonds')
    expect(experience.symbols.definitions.A?.label).toBe('Ace of spades')
    expect(experience.symbols.definitions.BADGE?.image).not.toBe(experience.symbols.definitions.WILD?.image)
    for (const symbol of Object.values(experience.symbols.definitions)) {
      expect(symbol?.image).toContain('FortuneForge.Games.FrontierFortune.Client')
      expect(symbol?.image).not.toContain('FortuneForge.Games.HighNoonFortune.Client')
    }
  })

  it('guides all sixteen Arcane Archives reel symbols', () => {
    const arcane = ARCANE_ARCHIVES_SLOT_GAME.experience
    expect(arcane.features).toEqual({})
    expect(arcane.rules.defaultWagerRand).toBe(3)
    expect(arcane.help.wildSubstitution).toBe(false)
    expect(arcane.help.freeGames).toBeUndefined()
    expect(arcane.symbols.guideNote).toBeUndefined()
    const guide = arcane.symbols.guideEntries
    expect(guide.map(entry => entry.symbol).sort()).toEqual(Object.keys(arcane.symbols.definitions).sort())
    expect(guide.filter(entry => entry.secondValue).map(entry => entry.symbol)).toEqual(['2', '3', '4', '5', '6'])
    expect(guide.filter(entry => entry.companionSymbol).map(entry => [entry.symbol, entry.companionSymbol, entry.firstValue])).toEqual([
      ['POWER', 'WAND', '2×'], ['BOLT', 'WAND', '4×'], ['FORTUNE_RUNE', 'WAND', '10×'],
    ])
    const ingredients = guide.filter(entry => entry.firstValue === 'Ingredient')
    expect(ingredients).toHaveLength(6)
    expect(ingredients.every(entry => entry.details?.map(detail => detail.label).join(',') === 'Main,Secondary')).toBe(true)
    expect(guide.find(entry => entry.symbol === 'ACE')?.firstValue).toBe('Match 3+ Grimoires consecutively on a payline')
    expect(Object.keys(arcane.symbols.definitions)).toHaveLength(16)
    expect(Object.values(arcane.symbols.definitions).map(symbol => symbol?.label)).toEqual([
      'Ogham Right', 'Ogham Left', 'Ogham Three Slashes', 'VII', 'Pentagram',
      'Enchanted Wand', 'Aether Constellation', 'Fortune Constellation', 'Lightning Constellation', 'Grand Grimoire',
      'Mandrake Root', 'Nightshade Berries', 'Mooncap Mushroom', 'Phoenix Feather', 'Wolfsbane Wine', 'Quicksilver',
    ])
    expect(arcane.rules.initialReels).toHaveLength(5)
    for (const reel of arcane.rules.initialReels) {
      expect(reel).toHaveLength(4)
      expect(reel.every(symbol => arcane.symbols.definitions[symbol] !== undefined)).toBe(true)
    }
    expect(arcane.symbols.definitions['7']).toBeUndefined()
    expect(ARCANE_ARCHIVES_SLOT_GAME.catalog.image).toMatch(/arcane-archives-owl-v2\.webp$/)
    expect(SLOT_GAME_CATALOG.find(game => game.id === 'arcane-archives')?.image)
      .toMatch(/arcane-archives-title-v1\.webp$/)
  })

  it('registers Pharaoh’s Ascent with its guardian offerings', () => {
    const newGames = [
      [PHARAOHS_ASCENT_SLOT_GAME, null, 'divine-offering'],
    ] as const

    expect(LEGACY_SLOT_GAME_MANIFESTS).toHaveLength(18)
    for (const [game, actorName, presentation] of newGames) {
      expect(game.routes.play).toBe('/slots/pharaohs-ascent')
      expect(game.routes.demo).toBeNull()
      if (actorName) expect(game.experience.features.moneyGrab?.actorName).toContain(actorName)
      else expect(game.experience.features.moneyGrab).toBeUndefined()
      expect(game.experience.features.collections?.presentation).toBe(presentation)
      expect(game.experience.features.collections?.entries).toHaveLength(4)
      expect(game.experience.help.extraSections?.length).toBeGreaterThanOrEqual(2)
      expect(game.experience.symbols.guideEntries.some(entry => entry.symbol === 'BOLT')).toBe(
        Boolean(game.experience.features.energy || game.experience.features.lightningCollection),
      )
      expect(game.experience.symbols.guideEntries.some(entry => entry.symbol === 'PAW')).toBe(Boolean(game.experience.features.moneyGrab))
      expect(new Set(
        Object.values(game.experience.symbols.definitions)
          .flatMap((definition) => definition ? [definition.label] : []),
      ).size).toBe(15)
      expect(game.catalog.image).toMatch(/title-v1\.webp$/)
      expect(game.experience.symbols.definitions.PAW).toBeUndefined()
      expect(game.experience.symbols.definitions.RAND_1).toBeUndefined()
      for (const symbol of ['BOLT', 'BANANA', 'SEAL_SYNC', 'SEAL_ROWS', 'SEAL_PAW', 'SEAL_RAND']) {
        expect(game.experience.symbols.definitions[symbol]).toBeDefined()
      }
    }

  })

  it('registers paid-only Crooked Road catalogue metadata without a host-owned feature adapter', () => {
    const { experience, routes, catalog } = CROOKED_ROAD_SLOT_GAME
    expect(routes).toEqual({ play: '/slots/crooked-road', demo: null })
    expect(catalog).toMatchObject({ id: 'crooked-road', title: 'The Crooked Road' })
    expect(experience.rules.gameId).toBe('crooked-road-v1')
    expect(experience.symbols.serverSymbolSetId).toBe('crooked-road-v1-symbols')
    expect(Object.keys(experience.symbols.definitions).sort()).toEqual(['2', '3', '4', '5', '6', '7', 'ACE', 'FREE', 'POWER'])
    expect(experience.rules.initialReels).toHaveLength(5)
    expect(experience.rules.initialReels.every(reel => reel.length === 3)).toBe(true)
    expect(experience.help.paylineCount).toBe(10)
    expect(experience.help.paylinePatternIds).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(experience.rules.pointValueInCents).toBe(1)
    expect(experience.rules.wagerOptions[0]).toBe(100)
    expect(experience.rules.wagerOptions.at(-1)).toBe(5000)
    expect(experience.features.collections).toBeUndefined()
    expect(experience.features.energy).toBeUndefined()
    expect(experience.features.moneyGrab).toBeUndefined()
    expect(experience.help.freeGames).toBeUndefined()
    expect(experience.symbols.guideEntries.map(entry => entry.symbol).sort()).toEqual(Object.keys(experience.symbols.definitions).sort())
    expect(experience.symbols.guideEntries.find(entry => entry.symbol === 'FREE')?.secondValue).toBe('1 funded journey ticket')
    expect(experience.features.specialRound).toBeUndefined()
    expect(experience.presentation?.FeaturePanel).toBeUndefined()
    expect(experience.featureActions).toBeUndefined()
    expect(catalog.image).toBe(experience.symbols.definitions['7']?.image)
    expect(LEGACY_SLOT_GAME_MANIFESTS.some(game => game.id === 'samurai-fortune')).toBe(false)
    expect(JSON.stringify(experience)).not.toMatch(/samurai|blade.trial|clan.crest/i)
    const Help = experience.presentation?.winHelp?.Content
    expect(Help).toBeTypeOf('function')
    if (Help) {
      const markup = renderToStaticMarkup(createElement(Help, { onClose: () => undefined }))
      expect(markup.match(/aria-label="Line \d+: rows/g)).toHaveLength(10)
      expect(markup).toContain('Five reels, three rows')
      expect(markup).toContain('journey ticket')
    }
  })

  it('registers Gold Foundry with cash ingots and no new free-spin features', () => {
    const { experience, routes } = GOLD_FOUNDRY_SLOT_GAME
    const { features, help, symbols } = experience
    expect(routes.play).toBe('/slots/gold-foundry')
    expect(routes.demo).toBe('/slots/gold-foundry/demo')
    expect(experience.rules.gameId).toBe('gold-foundry-v1')
    expect(features.collections).toBeUndefined()
    expect(features.specialRound).toBeUndefined()
    expect(help.freeGames).toBeUndefined()
    expect(features.energy?.symbol).toBe('BOLT')
    expect(features.moneyGrab).toMatchObject({
      collectorSymbol: 'PAW',
      presentation: 'separate-award',
      valueSymbols: ['SEAL_ROWS', 'SEAL_SYNC', 'SEAL_PAW', 'SEAL_RAND'],
    })
    expect(symbols.guideEntries.filter(entry => entry.firstLabel === '3 / 4')
      .map(entry => entry.symbol)).toEqual(expect.arrayContaining(['SEAL_ROWS', 'SEAL_SYNC', 'SEAL_PAW', 'SEAL_RAND']))
    expect(symbols.guideEntries.find(entry => entry.symbol === 'PAW')?.firstLabel).toBe('1 crucible')
    expect(symbols.definitions.SEAL_ROWS?.wagerMultiplier).toBe(0.5)
    expect(symbols.definitions.SEAL_SYNC?.wagerMultiplier).toBe(1)
    expect(symbols.definitions.SEAL_PAW?.wagerMultiplier).toBe(1.5)
    expect(symbols.definitions.SEAL_RAND?.wagerMultiplier).toBe(2)
    expect(symbols.definitions.RAND_1).toBeUndefined()
  })

  it('registers eight second-wave games with complete distinct themed contracts', () => {
    expect(SECOND_WAVE_SLOT_GAMES).toHaveLength(8)
    expect(new Set(SECOND_WAVE_SLOT_GAMES.map((game) => game.id)).size).toBe(8)

    for (const game of SECOND_WAVE_SLOT_GAMES) {
      expect(game.routes.play).toBe(game.id === 'robot-revolution' ? '/slots/sunstone-eclipse' : `/slots/${game.id}`)
      expect(game.routes.demo).toBe(['crooked-road', 'robot-revolution'].includes(game.id) ? null : `/slots/${game.id}/demo`)
      expect(game.experience.cabinet.backdropImage).toMatch(/\.webp$/)
      if (game.id === 'neon-nights' || game.id === 'crooked-road') continue
      if (game.id === 'robot-revolution') {
        expect(game.experience.features.collections).toBeUndefined()
        expect(game.experience.features.energy).toBeUndefined()
        expect(game.experience.features.moneyGrab).toBeUndefined()
        expect(game.experience.help.extraSections).toHaveLength(3)
        expect(game.experience.symbols.animationSymbolIds).toEqual([
          'GLYPH_FLAME', 'GLYPH_RAIN', 'GLYPH_WIND', 'GLYPH_EARTH', 'GLYPH_REED',
          'FEATHER', 'SERPENT', 'EAGLE', 'JAGUAR', 'SUNSTONE', 'WILD',
        ])
        expect(game.experience.symbols.guideEntries).toHaveLength(12)
        for (const symbol of game.experience.rules.initialReels.flat()) expectDefinedSymbol(game.id, symbol)
        continue
      }
      const hasNoCollections = new Set([
        'robot-revolution',
        'phantom-manor',
        'candy-carnival',
        'nordic-legends',
      ]).has(game.id)
      expect(game.experience.features.collections?.entries ?? []).toHaveLength(hasNoCollections ? 0 : 4)
      expect(game.experience.help.extraSections).toHaveLength(game.id === 'dragon-hoard' ? 4 : 2)
      expect(game.experience.symbols.guideEntries.some(entry => entry.symbol === 'BOLT')).toBe(Boolean(game.experience.features.energy))
      expect(game.experience.symbols.guideEntries.some(entry => entry.symbol === 'PAW')).toBe(Boolean(game.experience.features.moneyGrab))
      const symbolIds = Object.keys(game.experience.symbols.definitions)
      expect(new Set(
        Object.values(game.experience.symbols.definitions)
          .flatMap((definition) => definition ? [definition.label] : []),
      ).size, game.id).toBe(game.id === 'dragon-hoard' ? 15 : 23)
      if (game.id === 'dragon-hoard') {
        expect(symbolIds.sort()).toEqual([
          '2', '3', '4', '5', '6', '7', '8', 'ACE', 'BANANA', 'FREE', 'POWER',
          'SEAL_PAW', 'SEAL_RAND', 'SEAL_ROWS', 'SEAL_SYNC',
        ])
        continue
      }
      expect(symbolIds, game.id).toHaveLength(23)
      for (const symbol of WUKONG_FEATURE_SYMBOL_IDS) {
        expect(game.experience.symbols.definitions[symbol]).toBeDefined()
      }
    }
  })

  it('gives every non-Wukong/Pirates shared-host game its own settled-outcome narrative', () => {
    const themedGames = LEGACY_SLOT_GAME_MANIFESTS.filter((game) =>
      !STANDALONE_SLOT_GAME_IDS.has(game.id) && game.id !== 'wukong-journey-to-the-west' && game.id !== 'pirates-fortune',
    )

    expect(themedGames).toHaveLength(12)
    for (const game of themedGames) {
      const narrative = game.experience.outcomeNarrative
      expect(narrative, `${game.id} is missing outcome copy`).toBeDefined()
      expect(narrative?.lossTitle).toBeTruthy()
      expect(narrative?.winTitle).toBeTruthy()
      expect(narrative?.greatWinTitle).toBeTruthy()
      expect(narrative?.bigWinTitle).toBeTruthy()
      expect(narrative?.freeGameSingular).toBeTruthy()
      expect(narrative?.freeGamePlural).toBeTruthy()
      if (game.id === 'robot-revolution') {
        expect(narrative?.lossNextAction).toBe('')
        expect(narrative?.winNextAction).toBe('')
        expect(game.experience.presentation?.outcomePresentation).toBe('ambient')
      } else {
        expect(narrative?.lossNextAction).toBeTruthy()
        expect(narrative?.winNextAction).toBeTruthy()
      }
      expect(narrative?.bonusNextAction).toBeTruthy()
      expect(game.experience.cabinet.celebrationEffect).toBeTruthy()
      if (!narrative) continue

      expect(describeSpinOutcome({
        awardRand: 500,
        wagerRand: 10,
        freeSpinsAwarded: 0,
        narrative,
      })).toMatchObject({
        kind: 'big-win',
        title: narrative.bigWinTitle,
        awardRand: 500,
        nextAction: narrative.winNextAction,
      })
      expect(describeSpinOutcome({
        awardRand: 0,
        wagerRand: 10,
        freeSpinsAwarded: 1,
        narrative,
      })).toMatchObject({
        kind: 'bonus',
        title: `1 ${narrative.freeGameSingular} won`,
        nextAction: narrative.bonusNextAction,
      })
    }
    expect(new Set(themedGames.map((game) => game.experience.outcomeNarrative?.bigWinTitle)).size)
      .toBe(themedGames.length)
    expect(new Set(themedGames.map((game) => game.experience.cabinet.celebrationEffect)).size)
      .toBe(themedGames.length)
  })

  it('gives free-spin rounds distinct, named feature contracts', () => {
    const features = LEGACY_SLOT_GAME_MANIFESTS
      .filter((game) => !['gold-foundry', 'neon-nights', 'arcane-archives', 'high-noon-fortune', 'crooked-road'].includes(game.id))
      .map((game) => game.experience.features.specialRound)

    expect(features.every(Boolean)).toBe(true)
    expect(new Set(features.map((feature) => feature?.id)).size).toBe(13)
    for (const feature of features) {
      expect(feature?.title).toBeTruthy()
      expect(feature?.earnLabel).toBeTruthy()
      expect(feature?.earnHint).toBeTruthy()
      expect(Object.keys(feature?.activeModes ?? {})).not.toHaveLength(0)
    }
  })

  it('keeps representative reel art in game manifests and title art in the lobby catalogue', () => {
    for (const gameId of REEL_SYMBOL_CATALOG_GAME_IDS) {
      const game = requireGame(gameId)
      const reelSymbol = game.experience.symbols.definitions[gameId === 'gold-foundry' ? 'PAW' : gameId === 'robot-revolution' ? 'SUNSTONE' : '7']
      const catalogEntry = SLOT_GAME_CATALOG.find((candidate) => candidate.id === gameId)
      const catalogueArt = getCataloguePresentationArt(game.routes.play)

      expect(reelSymbol).toBeDefined()
      expect(game.catalog.image).toBe(reelSymbol?.image)
      expect(catalogueArt, gameId).toBeDefined()
      expect(catalogEntry?.image, gameId).toBe(catalogueArt?.src)
      expect(decodeSymbolImage(reelSymbol?.image)).not.toContain('Segoe UI Emoji')
    }
  })

  it('uses artwork rather than emoji-rendered artwork for every reel symbol', () => {
    for (const game of LEGACY_SLOT_GAME_MANIFESTS) {
      for (const cabinetImage of [
        game.experience.cabinet.emblemImage,
        game.experience.cabinet.accentImage,
        game.experience.cabinet.backdropImage,
      ]) {
        expect(decodeSymbolImage(cabinetImage)).not.toContain('Segoe UI Emoji')
      }
      for (const symbol of Object.values(game.experience.symbols.definitions)) {
        expect(symbol?.image, `${game.id} is missing artwork for ${symbol?.label ?? 'a reel symbol'}`).toBeTruthy()
        expect(decodeSymbolImage(symbol?.image)).not.toContain('Segoe UI Emoji')
      }
    }
  })

  it('uses dedicated candy artwork for every Candy Carnival symbol', () => {
    const symbols = Object.values(CANDY_CARNIVAL_SLOT_GAME.experience.symbols.definitions)

    expect(symbols).not.toHaveLength(0)
    for (const symbol of symbols) {
      expect(symbol?.image).toMatch(/\/games\/CandyCarnival\/client\/FortuneForge\.Games\.CandyCarnival\.Client\/(?:dist|src)\/assets\/art\/optimized\//i)
    }
  })

  it('maps the pirate skin to gems and a skull-and-crossbones collector', () => {
    const { collections, moneyGrab } = PIRATES_FORTUNE_SLOT_GAME.experience.features

    expect(collections?.ariaLabel).toBe('Treasure gem collections')
    expect(collections?.itemLabel).toBe('gems')
    expect(collections?.presentation).toBe('gem-hoard')
    expect(collections?.entries.map((collection) => collection.id)).toEqual([
      'sync',
      'rows',
      'paw',
      'rand',
    ])
    expect(collections?.entries.map((collection) => collection.shortLabel)).toEqual([
      'Ruby',
      'Lapis',
      'Orange',
      'Emerald',
    ])
    expect(collections?.entries.map((collection) => collection.containerImage)).toEqual([
      undefined, undefined, undefined, undefined,
    ])
    const symbolImages = Object.values(PIRATES_FORTUNE_SLOT_GAME.experience.symbols.definitions)
      .flatMap((symbol) => symbol ? [symbol.image, symbol.animatedImage ?? ''] : [])
    expect(symbolImages.join('\n')).not.toContain('/chests/')
    expect(existsSync(new URL('../../assets/slots/games/pirates-fortune/optimized/chests/ruby/level-1.png', import.meta.url))).toBe(false)
    expect(collections?.entries.map((collection) => collection.requiredCount)).toEqual([25, 25, 25, 25])
    expect(existsSync(new URL('../../assets/slots/games/pirates-fortune/chests', import.meta.url))).toBe(false)
    expect(moneyGrab?.collectorSymbol).toBe('PAW')
    expect(PIRATES_FORTUNE_SLOT_GAME.experience.symbols.definitions.PAW?.label).toContain('Purse')
    expect(PIRATES_FORTUNE_SLOT_GAME.experience.symbols.definitions.POWER?.label).toContain('Jolly Roger')
    expect(PIRATES_FORTUNE_SLOT_GAME.experience.symbols.definitions.FREE?.label).toContain('Treasure Map')
    expect(PIRATES_FORTUNE_SLOT_GAME.experience.symbols.definitions.SEAL_SYNC?.label).toContain('gem')
    expect(PIRATES_FORTUNE_SLOT_GAME.experience.symbols.guideEntries).toContainEqual(
      expect.objectContaining({ symbol: 'RAND_05', firstValue: '0.5×–5× wager' }),
    )
    expect(PIRATES_FORTUNE_SLOT_GAME.experience.symbols.definitions.PAW?.image).not.toBe(
      WUKONG_SLOT_GAME.experience.symbols.definitions.PAW?.image,
    )
  })

  it('gives four shared featured games named special rounds with matching server schemas and sound sets', () => {
    const featured = [
      [PHARAOHS_ASCENT_SLOT_GAME, 'pharaoh-ascent', 'pharaohs-ascent-audio-v1', 24, 3, 6, true],
      [GODS_OF_OLYMPUS_SLOT_GAME, 'olympus-trial', GODS_OF_OLYMPUS_SOUNDS.id, 28, 4, 6, true],
      [PIRATES_FORTUNE_SLOT_GAME, 'pirates-broadside', 'pirates-fortune-audio-v9', 25, 3, 7, true],
      [ROYAL_DRAW_SLOT_GAME, 'royal-high-stakes', 'royal-draw-audio-v1', 24, 3, 6, true],
    ] as const

    for (const [game, roundId, soundId, collectionTarget, scatterCount, scatterAward, usesCollections] of featured) {
      expect(game.experience.features.specialRound?.id).toBe(roundId)
      expect(game.experience.features.collections?.entries.every(
        (collection) => collection.requiredCount === collectionTarget,
      ) ?? false).toBe(usesCollections)
      expect(game.experience.help.freeGames).toMatchObject({
        requiredSymbols: scatterCount,
        awardedSpins: scatterAward,
      })
      expect(game.experience.symbols.serverSymbolSetId).toBe(game.id === 'dragon-hoard' ? 'midnight-vault-symbols-v1' : 'classic-symbols-v3')
      expect(game.experience.sounds.id).toBe(soundId)
    }
  })

  it('gives three more themed games distinct special rounds through the shared showcase contract', () => {
    const featured = [
      [PHANTOM_MANOR_SLOT_GAME, 'phantom-midnight-seance', 'phantom-manor-audio-v1', 18, 3, 5, false],
      [OCEAN_ODYSSEY_SLOT_GAME, 'ocean-pearl-voyage', 'ocean-odyssey-audio-v1', 28, 4, 6, true],
      [DRAGON_HOARD_SLOT_GAME, 'dragon-ember-siege', 'dragon-hoard-audio-v1', 30, 3, 10, true],
    ] as const

    for (const [game, roundId, soundId, collectionTarget, scatterCount, scatterAward, usesCollections] of featured) {
      expect(game.experience.features.specialRound?.id).toBe(roundId)
      expect(game.experience.features.collections?.entries.every(
        (collection) => collection.requiredCount === collectionTarget,
      ) ?? false).toBe(usesCollections)
      expect(game.experience.help.freeGames).toMatchObject({
        requiredSymbols: scatterCount,
        awardedSpins: scatterAward,
      })
      expect(game.experience.symbols.serverSymbolSetId).toBe(game.id === 'dragon-hoard' ? 'midnight-vault-symbols-v1' : 'classic-symbols-v3')
      expect(game.experience.sounds.id).toBe(soundId)
    }
  })

  it('keeps Sunstone Eclipse’s Sunwheel and paid Eclipse contract separate from historical free games', () => {
    const { experience } = ROBOT_REVOLUTION_SLOT_GAME
    expect(experience.features.specialRound).toMatchObject({
      id: 'sunstone-eclipse', title: 'Totality', earnStyle: 'altar',
      earnLabel: 'One Eclipse on the centre reel awakens five paid Eclipse rounds.',
    })
    expect(experience.features.specialRound?.activeModes).toMatchObject({
      'solar-eclipse': 'Solar Eclipse · clockwise Sunwheel · saved wager',
      'lunar-eclipse': 'Lunar Eclipse · anticlockwise Sunwheel · saved wager',
    })
    expect(experience.help.freeGames).toBeUndefined()
    expect(experience.rules.defaultWagerRand).toBe(3)
    expect(experience.rules.wagerOptions[0]).toBe(12)
    expect(experience.rules.wagerOptions.at(-1)).toBe(300)
    expect(experience.sounds.id).toBe('sunstone-eclipse-audio-v1')
    expect(experience.presentation?.SpinFeaturePanel).toBeTypeOf('function')
    expect(experience.presentation?.featurePaylineIds).toEqual([1001, 1002, 1003, 1010, 1011, 1012, 1013, 1021, 1022, 1023])
    expect(experience.symbols.compatibleServerSymbolSetIds).toEqual(['fifth-sun-symbols-v1', 'classic-symbols-v3'])
    expect(experience.symbols.guideEntries.find(entry => entry.symbol === 'SOLAR_ECLIPSE')).toMatchObject({
      companionSymbol: 'LUNAR_ECLIPSE', firstLabel: '1 on reel 3', firstValue: '5 paid Eclipse rounds', secondValue: '3 Sunwheel alignments',
    })
  })

  it('gives the remaining showcase slots matched special rounds and audio', () => {
    const featured = [
      [CANDY_CARNIVAL_SLOT_GAME, 'candy-sugar-parade', 'candy-carnival-audio-v1', 20, 4, 5, false],
      [NORDIC_LEGENDS_SLOT_GAME, 'nordic-valhalla-voyage', 'nordic-legends-audio-v1', 28, 4, 6, false],
    ] as const

    for (const [game, roundId, soundId, collectionTarget, scatterCount, scatterAward, usesCollections] of featured) {
      expect(game.experience.features.specialRound?.id).toBe(roundId)
      expect(game.experience.features.collections?.entries.every(
        (collection) => collection.requiredCount === collectionTarget,
      ) ?? false).toBe(usesCollections)
      expect(game.experience.help.freeGames).toMatchObject({
        requiredSymbols: scatterCount,
        awardedSpins: scatterAward,
      })
      expect(game.experience.symbols.serverSymbolSetId).toBe('classic-symbols-v3')
      expect(game.experience.sounds.id).toBe(soundId)
    }
  })

  it('varies earn paths while limiting energy and direct multiplier tokens', () => {
    const featured = [
      PHARAOHS_ASCENT_SLOT_GAME, GODS_OF_OLYMPUS_SLOT_GAME,
      PIRATES_FORTUNE_SLOT_GAME, ROYAL_DRAW_SLOT_GAME,
      ROBOT_REVOLUTION_SLOT_GAME, PHANTOM_MANOR_SLOT_GAME, OCEAN_ODYSSEY_SLOT_GAME,
      DRAGON_HOARD_SLOT_GAME, CANDY_CARNIVAL_SLOT_GAME,
      NORDIC_LEGENDS_SLOT_GAME,
    ]

    expect(featured.filter((game) => game.experience.features.energy)).toHaveLength(3)
    expect(featured.filter((game) => !game.experience.features.moneyGrab)).toHaveLength(7)
    expect(featured.filter((game) => !game.experience.features.collections)).toHaveLength(4)
    expect([...new Set(featured.map((game) => game.experience.features.specialRound?.earnStyle))].sort())
      .toEqual(['altar', 'buckets', 'cards', 'gates'])
  })

  it('defines every symbol referenced by rules, help, and optional features', () => {
    for (const game of LEGACY_SLOT_GAME_MANIFESTS) {
      for (const reel of game.experience.rules.initialReels) {
        for (const symbol of reel) expectDefinedSymbol(game.id, symbol)
      }
      for (const entry of game.experience.symbols.guideEntries) {
        expectDefinedSymbol(game.id, entry.symbol)
      }

      const { collections, energy, moneyGrab } = game.experience.features
      if (energy) expectDefinedSymbol(game.id, energy.symbol)
      if (moneyGrab) expectDefinedSymbol(game.id, moneyGrab.collectorSymbol)
      for (const collection of collections?.entries ?? []) {
        expectDefinedSymbol(game.id, collection.symbol)
      }
    }
  })

  it('renders only the winning-line patterns configured for the game', () => {
    const markup = renderToStaticMarkup(createElement(WinHelpDialog, {
      isOpen: true,
      closeButtonRef: createRef<HTMLButtonElement>(),
      help: PIRATES_FORTUNE_SLOT_GAME.experience.help,
      symbolSet: PIRATES_FORTUNE_SLOT_GAME.experience.symbols,
      onClose: () => undefined,
    }))
    const renderedPaylines = markup.match(/aria-label="Valid five-symbol payline \d+"/g) ?? []

    expect(renderedPaylines).toHaveLength(23)
    expect(markup).toContain('aria-label="Valid five-symbol payline 23"')
    expect(markup).toContain('aria-label="Valid five-symbol payline 21"')
    expect(markup).toContain('aria-label="Valid five-symbol payline 22"')
  })

  it('gives Wukong a complete celestial feature set without duplicate Nimbus symbols', () => {
    const collections = WUKONG_SLOT_GAME.experience.features.collections?.entries
    expect(WUKONG_SLOT_GAME.experience.rules.gameId).toBe('wukong-journey-v1')
    expect(collections).toHaveLength(4)
    expect(collections?.map((collection) => collection.label)).toEqual([
      'Synced reels',
      'Extra rows',
      'Monkey paw rush',
      'Rand column',
    ])
    expect(collections?.every(
      (collection) => collection.requiredCount === 40,
    )).toBe(true)
    expect(WUKONG_SLOT_GAME.experience.symbols.definitions.POWER?.image).not.toBe(
      WUKONG_SLOT_GAME.experience.symbols.definitions.SEAL_SYNC?.image,
    )
    expect(WUKONG_SLOT_GAME.experience.symbols.definitions.POWER?.label.toLowerCase()).not.toContain('hammer')
    expect(WUKONG_SLOT_GAME.experience.symbols.definitions.POWER?.label).toContain('Nimbus')
    expect(WUKONG_SLOT_GAME.experience.symbols.definitions['2']?.label).toBe('Staff strike')
    expect(WUKONG_SLOT_GAME.experience.symbols.definitions['2']?.image).toBe(
      WUKONG_SLOT_GAME.experience.symbols.definitions['7']?.image,
    )
    expect(WUKONG_SLOT_GAME.experience.symbols.definitions['2']?.label).not.toContain('Nimbus')
    expect(Object.values(WUKONG_SLOT_GAME.experience.symbols.definitions)
      .filter((definition) => definition?.label.toLowerCase().includes('nimbus')),
    ).toHaveLength(1)
    expect(collections?.every((collection) => collection.rewardDescription)).toBe(true)
    expect(collections?.map((collection) => collection.displayLabel)).toEqual([
      'Mirror Reel',
      '+2 Rows',
      'Paw Rush',
      'Rand Reel',
    ])
    expect(WUKONG_SLOT_GAME.experience.features.moneyGrab?.collectorSymbol).toBe('PAW')
    expect(WUKONG_SLOT_GAME.experience.symbols.definitions.FREE).toBeUndefined()
    expect(WUKONG_SLOT_GAME.experience.symbols.guideEntries.map((entry) => entry.symbol)).not.toContain('FREE')
    expect(WUKONG_SLOT_GAME.experience.rules.initialReels.flat()).not.toContain('FREE')
    expect(WUKONG_SLOT_GAME.experience.rules.initialReels.flat()).toContain('PAW')
    expect(WUKONG_SLOT_GAME.experience.help.freeGames).toBeUndefined()
    expect(WUKONG_SLOT_GAME.experience.features.specialRound?.earnLabel).not.toContain('FREE GAME')
    expect(WUKONG_SLOT_GAME.experience.help.extraSections).toHaveLength(2)
    expect(WUKONG_SLOT_GAME.experience.shellBackdrop).toBe('theme')
    expect(WUKONG_SLOT_GAME.experience.cabinet.pageBackdropImage).toBeTruthy()
    expect(WUKONG_SLOT_GAME.experience.cabinet.visualsBackdropImage).toBeTruthy()

    const rainbowCollections = RAINBOW_REALM_SLOT_GAME.experience.features.collections
    expect(rainbowCollections?.ariaLabel).toBe('Orchard charm collections')
    expect(rainbowCollections?.presentation).toBe('juice-glass')
    expect(rainbowCollections?.entries.map((collection) => collection.id)).toEqual([
      'sync',
      'rows',
      'paw',
      'rand',
    ])
    expect(rainbowCollections?.entries.every((collection) => collection.requiredCount === 60)).toBe(true)
    const rainbowSymbols = RAINBOW_REALM_SLOT_GAME.experience.symbols
    const rainbowAnimationSymbols = getSlotAnimationSymbolIds(rainbowSymbols)
    expect(RAINBOW_REALM_SLOT_GAME.experience.features.energy).toBeUndefined()
    expect(rainbowSymbols.definitions.BOLT).toBeDefined()
    expect(RAINBOW_REALM_SLOT_GAME.experience.rules.initialReels.flat()).not.toContain('BOLT')
    expect(rainbowAnimationSymbols).not.toContain('BOLT')
    expect(rainbowAnimationSymbols).toEqual(expect.arrayContaining(['A', 'J', 'K', 'Q']))
    expect(rainbowAnimationSymbols.some(symbol => symbol.startsWith('RAND_'))).toBe(false)
    expect(rainbowSymbols.guideEntries.some(({ symbol }) => symbol === 'BOLT' || symbol.startsWith('RAND_'))).toBe(false)
    expect(RAINBOW_REALM_SLOT_GAME.experience.help.freeGames).toEqual({
      requiredSymbols: 3,
      awardedSpins: 10,
      badge: 'BONUS',
      title: 'Orchard Rush bonus',
      symbolLabel: 'RAINBOW',
      awardLabel: 'Orchard Rush bonus spins',
    })
    expect(RAINBOW_REALM_SLOT_GAME.experience.features.specialRound?.earnLabel)
      .toContain('3 rainbows or fill a 60-charm glass to start a 10-spin Orchard Rush bonus round')
    expect(RAINBOW_REALM_SLOT_GAME.experience.symbols.guideEntries.find((entry) => entry.symbol === 'FREE')?.secondValue)
      .toBe('10 bonus spins')
    expect(RAINBOW_REALM_SLOT_GAME.experience.features.moneyGrab?.collectorSymbol).toBe('PAW')
    expect(RAINBOW_REALM_SLOT_GAME.experience.features.moneyGrab?.valueSymbols)
      .toEqual(['SEAL_SYNC', 'SEAL_ROWS', 'SEAL_PAW', 'SEAL_RAND'])
    expect(RAINBOW_REALM_SLOT_GAME.experience.symbols.definitions.PAW?.label).toContain('Wicker')
    expect(RAINBOW_REALM_SLOT_GAME.experience.help.extraSections).toHaveLength(2)
    for (const symbol of WUKONG_FEATURE_SYMBOL_IDS) {
      expect(WUKONG_SLOT_GAME.experience.symbols.definitions[symbol]).toBeDefined()
      expect(RAINBOW_REALM_SLOT_GAME.experience.symbols.definitions[symbol]).toBeDefined()
      expect(RAINBOW_REALM_SLOT_GAME.experience.symbols.definitions[symbol]?.image).not.toBe(
        WUKONG_SLOT_GAME.experience.symbols.definitions[symbol]?.image,
      )
    }
    expect(RAINBOW_REALM_SLOT_GAME.experience.symbols.definitions.PAW?.image).not.toBe(
      PIRATES_FORTUNE_SLOT_GAME.experience.symbols.definitions.PAW?.image,
    )
    expect(RAINBOW_REALM_SLOT_GAME.experience.symbols.guideEntries).toHaveLength(19)
    expect(PIRATES_FORTUNE_SLOT_GAME.experience.features.collections?.presentation).toBe('gem-hoard')
    expect(WUKONG_SLOT_GAME.experience.features.collections?.presentation).toBe('celestial-orbit')
    expect(new Set(
      Object.values(RAINBOW_REALM_SLOT_GAME.experience.symbols.definitions)
        .flatMap((definition) => definition ? [definition.label] : []),
    ).size).toBe(27)
    expect(WUKONG_SLOT_GAME.experience.symbols.definitions.RAND_05?.wagerMultiplier).toBe(0.5)
    expect(WUKONG_SLOT_GAME.experience.symbols.definitions.RAND_5?.wagerMultiplier).toBe(5)
    expect(getSlotSymbolValueLabel(
      WUKONG_SLOT_GAME.experience.symbols.definitions.RAND_05!,
      50,
    )).toBe('R25')
    expect(getSlotSymbolValueLabel(
      WUKONG_SLOT_GAME.experience.symbols.definitions.RAND_5!,
      50,
    )).toBe('R250')
    expect(getSlotSymbolValueLabel(
      RAINBOW_REALM_SLOT_GAME.experience.symbols.definitions.RAND_15!,
      50,
    )).toBe('R75')
  })

  it('offers wagers from R0.50 through R500 in R0.50 steps', () => {
    const { pointValueInCents, wagerOptions } = WUKONG_SLOT_GAME.experience.rules
    const randValues = wagerOptions.map((points) => slotPointsToRand(points, pointValueInCents))

    expect(randValues[0]).toBe(0.5)
    expect(randValues.at(-1)).toBe(500)
    expect(slotPointsToRand(1, pointValueInCents)).toBe(0.25)
    expect(randValues.every((value, index) => index === 0 || value - randValues[index - 1] === 0.5)).toBe(true)
  })

  it('rejects duplicate routes before the application starts', () => {
    expect(() => createSlotExperienceRouteMap([
      WUKONG_SLOT_GAME,
      { ...RAINBOW_REALM_SLOT_GAME, routes: { ...RAINBOW_REALM_SLOT_GAME.routes, demo: '/slots/wukong/demo' } },
    ])).toThrow("Duplicate slot route '/slots/wukong/demo'.")
  })
})
