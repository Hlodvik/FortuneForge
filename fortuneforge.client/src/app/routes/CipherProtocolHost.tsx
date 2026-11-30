import { lazy } from 'react'
import { PackagedSlotHost, type PackagedSlotHostProps } from './PackagedSlotHost'

const BundledGame = lazy(() => import('./CipherProtocolBundled'))

export function CipherProtocolHost(props: PackagedSlotHostProps) {
  return <PackagedSlotHost {...props} gameId="cipher-protocol" title="Nightwire" BundledGame={BundledGame} />
}
