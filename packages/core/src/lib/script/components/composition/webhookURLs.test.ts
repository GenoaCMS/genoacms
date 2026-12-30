import { describe, it, expect } from 'vitest'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

const LISTED = 'https://a.test'
const listed = (index: number): string => `${LISTED}/h${index}`

const refusalOf = async (urls: string[]): Promise<Parsed> => {
  const { webhookURLsRefusal } = await importModule('#lib/script/components/composition/webhookURLs.js')
  return webhookURLsRefusal(urls, [LISTED])
}

const refused = (code: string, detail: string): Parsed => ({ code, message: `${code}: ${detail}` })

describe('webhook URLs', () => {
  it('COMPONENTS.COMPOSITION-18: a list breaking a rule is refused with the first rule\'s reason', async () => {
    const tooMany = Array.from({ length: 17 }, (_, index) => listed(index))
    expect(await refusalOf(tooMany)).toEqual(refused('compositions/too-many-webhook-urls', 'at most 16'))

    expect(await refusalOf([listed(1), listed(1)])).toEqual(refused('compositions/duplicate-webhook-url', listed(1)))

    const long = `${LISTED}/${'x'.repeat(2049 - LISTED.length - 1)}`
    expect(long).toHaveLength(2049)
    for (const url of ['https://user:pw@a.test/h', 'ftp://a.test/h', long, 'not a url']) {
      expect(await refusalOf([url]), url).toEqual(refused('compositions/invalid-webhook-url', url))
    }

    expect(await refusalOf(['https://b.test/h'])).toEqual(refused('compositions/webhook-origin-not-allowed', 'https://b.test'))

    expect(await refusalOf(tooMany.map(() => 'not a url'))).toEqual(refused('compositions/too-many-webhook-urls', 'at most 16'))
    expect(await refusalOf(['not a url', 'not a url'])).toEqual(refused('compositions/duplicate-webhook-url', 'not a url'))
    expect(await refusalOf(['https://b.test/h', 'not a url'])).toEqual(refused('compositions/invalid-webhook-url', 'not a url'))

    expect(await refusalOf(tooMany.slice(0, 16))).toBeUndefined()
    expect(await refusalOf([])).toBeUndefined()
  })
})
