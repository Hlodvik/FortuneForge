// Edited: 2026-11-18T22:54:10-06:00 | Computer: Vinnabok
import type { SlotExperienceSet } from '../../../features/slots/config/slotExperienceSets'

import type { SlotGameCatalogDefinition } from '../catalogTypes'
export type { SlotGameCatalogDefinition } from '../catalogTypes'

type SlotGameManifestEnvelope = {
  id: string
  routes: {
    play: string | null
    demo: string | null
  }
  catalog: SlotGameCatalogDefinition
}

/** Descriptors retained for packages that publish the legacy experience metadata. */
export type SlotGameManifest = SlotGameManifestEnvelope & {
  clientKind?: never
  experience: SlotExperienceSet
}

/** Native clients own their rules, help, symbols and audio rather than host descriptors. */
export type NativeSlotGameManifest = SlotGameManifestEnvelope & {
  clientKind: 'native'
  experience: {
    id: string
    serverGameId: string
    shellBackdrop: SlotExperienceSet['shellBackdrop']
  }
}

export type SlotRouteManifest = SlotGameManifest | NativeSlotGameManifest

export const isNativeSlotGameManifest = (manifest: SlotRouteManifest): manifest is NativeSlotGameManifest =>
  manifest.clientKind === 'native'

export const isLegacySlotGameManifest = (manifest: SlotRouteManifest): manifest is SlotGameManifest =>
  !isNativeSlotGameManifest(manifest)

export type PackagedSlotGameManifestEnvelope = Omit<SlotGameManifest, 'experience'> & {
  experience: unknown
}

/**
 * Native metadata keeps its own explicit envelope. Package clients retaining
 * legacy descriptors publish structurally identical experience contracts from
 * separate declaration roots; keep their transitional assertion at this boundary.
 */
export function adoptPackagedSlotGameManifest(
  manifest: NativeSlotGameManifest,
): NativeSlotGameManifest
export function adoptPackagedSlotGameManifest(
  manifest: PackagedSlotGameManifestEnvelope,
): SlotGameManifest
export function adoptPackagedSlotGameManifest(
  manifest: PackagedSlotGameManifestEnvelope | NativeSlotGameManifest,
): SlotRouteManifest {
  return manifest as SlotRouteManifest
}

// Keep this helper deliberately small: manifests remain ordinary typed data
// that artists can copy, review, and preview without learning a framework.
export function defineSlotGame(manifest: SlotGameManifest): SlotGameManifest {
  return manifest
}

export function createSlotExperienceRouteMap(
  manifests: readonly SlotGameManifest[],
): Readonly<Record<string, SlotExperienceSet>> {
  const routes: Record<string, SlotExperienceSet> = {}
  for (const manifest of manifests) {
    for (const route of [manifest.routes.play, manifest.routes.demo]) {
      if (route === null) continue
      if (routes[route]) {
        throw new Error(`Duplicate slot route '${route}'.`)
      }
      routes[route] = manifest.experience
    }
  }
  return routes
}
