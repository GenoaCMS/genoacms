import { describe, it, expect } from 'vitest'
import { importModule } from '#lib/script/testing/requests.js'

interface OriginModule {
  previewOrigin: (previewURL: string) => string | undefined
  isAcceptedPreviewURL: (value: string) => boolean
}

const load = async (): Promise<OriginModule> => await importModule<OriginModule>('#lib/script/components/composition/preview/origin.js')

const WEB_URLS: Array<[string, string]> = [
  ['https://site.example/a?b#c', 'https://site.example'],
  ['http://localhost:5173', 'http://localhost:5173'],
  ['HTTPS://Site.Example:443/', 'https://site.example']
]
const OTHER_URLS = ['javascript:alert(1)', ' javascript:alert(1)', 'data:text/html,x', 'ftp://x', '/relative', 'not a url']
const CREDENTIAL_URLS = ['https://user:pass@site.example/', 'https://user@site.example/', 'https://:pass@site.example/']

describe('the origin of a preview URL', () => {
  it('COMPONENTS.PREVIEW-2: an http or https URL has an origin', async () => {
    const { previewOrigin } = await load()

    const origins = WEB_URLS.map(([url]) => previewOrigin(url))

    expect(origins).toEqual(WEB_URLS.map(([, origin]) => origin))
  })

  it('COMPONENTS.PREVIEW-2, COMPONENTS.F-36: any other URL has none', async () => {
    const { previewOrigin } = await load()

    for (const url of ['', ...OTHER_URLS]) expect(previewOrigin(url), url).toBeUndefined()
  })

  it('COMPONENTS.PREVIEW-2: a URL with credentials has no origin', async () => {
    const { previewOrigin } = await load()

    for (const url of CREDENTIAL_URLS) expect(previewOrigin(url), url).toBeUndefined()
  })

  it('COMPONENTS.COMPOSITION-6: an empty or a web URL is accepted, nothing else', async () => {
    const { isAcceptedPreviewURL } = await load()

    for (const url of ['', ...WEB_URLS.map(([web]) => web)]) expect(isAcceptedPreviewURL(url), url).toBe(true)
    for (const url of [...OTHER_URLS, ...CREDENTIAL_URLS]) expect(isAcceptedPreviewURL(url), url).toBe(false)
  })
})
