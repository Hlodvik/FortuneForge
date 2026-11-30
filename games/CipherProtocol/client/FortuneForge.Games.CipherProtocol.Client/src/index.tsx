import { CipherProtocolView } from './CipherProtocolView.js'
import { useCipherProtocol } from './useCipherProtocol.js'
import type { CipherProtocolProps } from './contracts.js'
export type { CipherProtocolProps, AuthenticatedFetch } from './contracts.js'
export { GAME_ID } from './contracts.js'
export function CipherProtocolGame(props: CipherProtocolProps) {
  return <CipherProtocolView controller={useCipherProtocol(props)} renderShell={props.renderShell} paymentAlerts={props.paymentAlerts} />
}
export default CipherProtocolGame
