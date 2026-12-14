import { StrictMode, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { settings } from '@genoacms/demo-support/instance'
import { loadPage, type Outcome } from '@genoacms/demo-support/page'
import { GenoaPage, GenoaProvider, react } from '@genoacms/react'
import { components } from './components/index'
import { passthrough } from './galaxy'
import { ui } from '@genoacms/demo-support/ui'
import '@genoacms/demo-support/site.css'

/**
 * A React consumer.
 *
 * Fetching and verifying is `loadPage`, shared with the other three demos and identical in all of
 * them. What is React's is `@genoacms/react`, which shows the page, and `src/components/`, this
 * application's own.
 *
 * **In an effect, not at build time.** The whole claim is that a consumer verifies for itself; a page
 * that arrived already rendered would have had that done on its behalf by something it cannot check.
 */

const HOISTING = { components: react(components), grants: { passthrough } }

const Refusal = ({ reason, detail }: { reason: string, detail?: string }): ReactNode =>
  <div className={ui.refusal}>
    <h2>{reason}</h2>
    {detail !== undefined && <pre>{detail}</pre>}
  </div>

const Loading = (): ReactNode =>
  <div className={ui.status} role="status">
    <div className={ui.spinner} aria-hidden="true" />
    <p>Fetching and verifying…</p>
  </div>

const App = (): ReactNode => {
  const [outcome, setOutcome] = useState<Outcome | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    void loadPage(settings(import.meta.env as Record<string, string | undefined>), HOISTING)
      .then(result => { if (!cancelled) setOutcome(result) })
    return () => { cancelled = true }
  }, [])

  if (outcome === undefined) return <Loading />
  if (!outcome.ok) return <Refusal reason={outcome.reason} detail={outcome.detail} />
  return <GenoaProvider genoa={outcome.genoa}><GenoaPage page={outcome.page} /></GenoaProvider>
}

createRoot(document.querySelector('#app') as HTMLElement).render(
  <StrictMode><App /></StrictMode>
)
