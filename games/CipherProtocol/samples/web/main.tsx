import { createRoot } from 'react-dom/client'
import { CipherProtocolGame, type AuthenticatedFetch } from '@fortuneforge/games-cipher-protocol'

const root = createRoot(document.getElementById('root')!)

async function openLocalGame() {
  const response = await fetch('/healthz', { cache: 'no-store' })
  if (!response.ok) throw new Error('Start the isolated local harness before opening this page.')
  const host = await response.json() as { accountId?: string; testFundsOnly?: boolean; productionEngine?: boolean }
  if (host.testFundsOnly !== true || host.productionEngine !== true || !host.accountId) {
    throw new Error('This host requires isolated test funds and the production game service.')
  }
  const accountId = host.accountId
  const authenticatedFetch: AuthenticatedFetch = (path, init = {}) => {
    if (!path.startsWith('/api/')) return Promise.reject(new Error('Use a local API path.'))
    const headers = new Headers(init.headers)
    headers.set('X-FortuneForge-Expected-Account', accountId)
    return fetch(path, { ...init, headers, credentials: 'same-origin' })
  }
  root.render(<CipherProtocolGame
    account={{ userId: accountId, balances: { slotsCredits: 0 } }}
    authenticatedFetch={authenticatedFetch}
    renderShell={({ children }) => <div style={{ height: '100dvh', display: 'grid', gridTemplateRows: 'auto minmax(0, 1fr)', overflow: 'hidden' }}>
      <header style={{ background: '#0b1824', color: '#dce9ee', padding: '7px 16px', font: '13px system-ui', borderBottom: '1px solid #2e4551' }}>Local test funds · Isolated account</header>
      {children}
    </div>}
  />)
}

void openLocalGame().catch(error => root.render(<p style={{ color: '#e9d6bb', padding: '24px', font: '16px system-ui' }}>{error instanceof Error ? error.message : 'The local test service is unavailable.'}</p>))
