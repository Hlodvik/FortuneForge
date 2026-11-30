import { createRoot } from 'react-dom/client'
import { CipherProtocolGame } from './index.js'
import type { CipherProtocolProps } from './contracts.js'
declare global { interface Window { cipherProtocolPorts?: CipherProtocolProps } }
// A local host can inject neutral authenticated ports before this module loads.
// With no ports this entry displays the real game in its disabled authentication state.
createRoot(document.getElementById('root')!).render(<CipherProtocolGame {...window.cipherProtocolPorts} />)
