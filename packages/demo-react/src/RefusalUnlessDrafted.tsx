import { useEffect, useState, type ReactNode } from 'react'
import type { Refusal } from '@genoacms/demo-support/refusal'
import { genoa } from './genoa'
import { RefusalBox } from './Status'

// SDK.D-15
const useDraftShown = (name: string): boolean => {
  const [drafted, setDrafted] = useState(false)
  useEffect(() => genoa.ondraft(name, draft => { setDrafted(draft !== undefined) }), [name])
  return drafted
}

/** What the published composition was refused with, for as long as no draft is shown in its place. */
const RefusalUnlessDrafted = ({ name, refusal }: { name: string, refusal: Refusal }): ReactNode =>
  useDraftShown(name) ? null : <RefusalBox {...refusal} />

export { RefusalUnlessDrafted }
