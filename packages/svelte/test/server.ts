import { render } from 'svelte/server'
import { hoistGenoa } from '@genoacms/sdk'
import { svelte } from '../src/index.js'
import Gallery from './fixtures/Gallery.svelte'
import Card from './fixtures/Card.svelte'
import Shown from './fixtures/Shown.svelte'

/**
 * The markup a server render of `composition` produces; loaded through Vite's server pipeline. `overrides`
 * replace members of the hoist, for a test that spies on one.
 */
const renderOnServer = async (composition: unknown, overrides: Record<string, unknown> = {}): Promise<string> => {
  const genoa = await hoistGenoa({ components: svelte({ Gallery, Card }) } as never)
  return render(Shown, { props: { genoa: { ...genoa, ...overrides }, composition } }).body
}

export { renderOnServer }
