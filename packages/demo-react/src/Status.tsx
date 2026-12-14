import type { ReactNode } from 'react'
import type { Refusal } from '@genoacms/demo-support/refusal'
import { ui } from '@genoacms/demo-support/ui'

const Loading = (): ReactNode =>
  <div className={ui.status} role="status">
    <div className={ui.spinner} aria-hidden="true" />
    <p>Fetching and verifying…</p>
  </div>

const RefusalBox = ({ reason, detail }: Refusal): ReactNode =>
  <div className={ui.refusal}>
    <h2>{reason}</h2>
    {detail !== undefined && <pre>{detail}</pre>}
  </div>

export { Loading, RefusalBox }
