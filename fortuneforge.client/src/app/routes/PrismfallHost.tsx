import { lazy } from 'react'
import { PackagedSlotHost, type PackagedSlotHostProps } from './PackagedSlotHost'

const BundledGame = lazy(() => import('./PrismfallBundled'))

export function PrismfallHost(props: PackagedSlotHostProps) {
  return <PackagedSlotHost {...props} gameId="ocean-odyssey" title="Prismfall" BundledGame={BundledGame} />
}
