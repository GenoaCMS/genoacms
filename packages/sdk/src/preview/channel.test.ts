import { describe, it, expect, vi, afterEach } from 'vitest'
import { UnreachableError, pageTreePath, type Source } from '../verify/client.js'
import { hoistGenoa } from '../index.js'
import * as keys from '../../test/keyManifests.js'
import {
  SIGNED_AT, TREE_DOCUMENT, root, HERO, OLDER_HERO, pathOf, heroTree, bylineTree, heroRoot, signed,
  signedDraft, bucket
} from '../../test/drafts.js'

/** PRV-2, PRV-3: the window channel a page editor posts drafts to, with real signed drafts. */

const SIGNING_MS = 60_000
const SETTLE_MS = 100
const PROTOCOL = 'genoacms.preview.v1'
const ORIGIN = 'https://cms.example.com'
const OTHER_ORIGIN = 'https://other-cms.example.com'
const ORIGIN_ERROR = 'preview origin must be an origin such as https://cms.example.com'
const COMPONENTS = { Hero: () => null, Byline: () => null }

const EARLIER = SIGNED_AT - 1_000
const LATER = SIGNED_AT + 1_000
const LATEST = SIGNED_AT + 2_000

/** A framed window: an `EventTarget` whose parent takes posted messages. */
const framedWindow = () => Object.assign(new EventTarget(), {
  parent: { postMessage: vi.fn() },
  postMessage: vi.fn()
})

const messageEvent = (data: unknown, origin: unknown, source: unknown): Event =>
  Object.assign(new Event('message'), { data, origin, source })

const draftMessage = (id: unknown, draft: unknown) => ({ protocol: PROTOCOL, kind: 'draft', id, draft })
const ready = (page: string) => ({ protocol: PROTOCOL, kind: 'ready', page })
const accepted = (id: string) => ({ protocol: PROTOCOL, kind: 'accepted', id })
const refused = (id: string, reason: unknown) => ({ protocol: PROTOCOL, kind: 'refused', id, reason })

const shown = (title: string) => ({ ok: true, name: 'home', root: heroRoot(title) })

const home = (title: string, over: Record<string, unknown> = {}) => signedDraft(heroTree(title), over)

const settle = async (): Promise<void> => await new Promise(resolve => setTimeout(resolve, SETTLE_MS))

interface Hoisting {
  storage?: Source
  components?: Record<string, unknown>
  documents?: Record<string, (id: string) => Promise<unknown>>
}

const hoisted = async (
  { storage = keys.recordingSource(bucket()).source, components = COMPONENTS, documents }: Hoisting = {}
) => await hoistGenoa({ rootPublicKey: root.publicKey, storage, components, documents } as never) as any

/** A hoisted SDK in a framed window, and the editor's side of it. */
const editing = async (hoisting: Hoisting = {}) => {
  const framed = framedWindow()
  vi.stubGlobal('window', framed)
  const genoa = await hoisted(hoisting)

  const send = (data: unknown, origin: unknown = ORIGIN, source: unknown = framed.parent): void => {
    framed.dispatchEvent(messageEvent(data, origin, source))
  }
  const posted = framed.parent.postMessage
  const answerTo = async (id: string) => await vi.waitFor(() => {
    const answer = posted.mock.calls.map(([message]) => message).find(message => message.id === id)
    expect(answer).toBeDefined()
    return answer
  })
  const submit = async (id: string, draft: unknown, origin: string = ORIGIN) => {
    send(draftMessage(id, draft), origin)
    return await answerTo(id)
  }
  const follow = (name: string) => {
    const show = vi.fn()
    const unfollow: () => void = genoa.ondraft(name, show)
    return Object.assign(show, { unfollow })
  }
  const open = (origin: string = ORIGIN): (() => void) => genoa.preview({ origin })

  return { framed, genoa, posted, send, answerTo, submit, follow, open }
}

/** A bucket whose reads of one path wait for `release`. */
const gatedAt = (path: string) => {
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const { source, reads } = keys.recordingSource(bucket())
  const storage: Source = {
    read: async asked => {
      const text = await source.read(asked)
      if (asked === path) await gate
      return text
    }
  }
  const requested = async (): Promise<void> => {
    await vi.waitFor(() => expect(reads).toContain(path))
  }
  return { storage, release, requested }
}

/** Fails if a web store is touched at all. */
const watchedStores = (): string[] => {
  const touched: string[] = []
  for (const store of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) {
    vi.stubGlobal(store, new Proxy({}, {
      get: (_target, member) => {
        touched.push(`${store}.${String(member)}`)
        return () => undefined
      },
      set: (_target, member) => {
        touched.push(`${store}.${String(member)}`)
        return true
      }
    }))
  }
  return touched
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('opening the preview channel', () => {
  it.fails('PRV-2: an origin that is not one is refused', async () => {
    const { open } = await editing()
    const invalid = [
      '*', 'https://cms.example.com/admin', 'https://cms.example.com/', 'ftp://cms.example.com',
      'https://CMS.example.com', 'https://cms.example.com:443', 'cms.example.com', 'null', ''
    ]

    for (const origin of invalid) {
      expect(() => open(origin), origin).toThrow(TypeError)
      expect(() => open(origin), origin).toThrow(ORIGIN_ERROR)
    }
    expect(() => open('http://localhost:5173')).not.toThrow()
  }, SIGNING_MS)

  it.fails('PRV-2: without a window nothing happens', async () => {
    vi.stubGlobal('window', undefined)
    const genoa = await hoisted()
    const unfollow = genoa.ondraft('home', vi.fn())

    const close = genoa.preview({ origin: ORIGIN })

    expect(close).toBeTypeOf('function')
    expect(() => { close(); unfollow() }).not.toThrow()
  }, SIGNING_MS)

  it.fails('PRV-2: an invalid origin throws without a window too', async () => {
    vi.stubGlobal('window', undefined)
    const genoa = await hoisted()

    expect(() => genoa.preview({ origin: '*' })).toThrow(ORIGIN_ERROR)
  }, SIGNING_MS)

  it.fails('PRV-2: a call that throws leaves the open channel working', async () => {
    const { submit, follow, open } = await editing()
    const show = follow('home')
    open()
    await submit('first', home('First'))

    expect(() => open('*')).toThrow(ORIGIN_ERROR)

    expect(await submit('next', home('Next', { signedAt: LATER }))).toEqual(accepted('next'))
    expect(show.mock.calls).toEqual([[shown('First')], [shown('Next')]])
  }, SIGNING_MS)

  it.fails('PRV-2: without a parent window nothing is listened to', async () => {
    const top = Object.assign(new EventTarget(), { parent: undefined as unknown, postMessage: vi.fn() })
    top.parent = top
    const listening = vi.spyOn(top, 'addEventListener')
    vi.stubGlobal('window', top)
    const genoa = await hoisted()
    const show = vi.fn()

    genoa.preview({ origin: ORIGIN })
    genoa.ondraft('home', show)
    top.dispatchEvent(messageEvent(draftMessage('own', home('Drafted')), ORIGIN, top))
    await settle()

    expect(listening).not.toHaveBeenCalled()
    expect(show).not.toHaveBeenCalled()
    expect(top.postMessage).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it.fails('PRV-2: messages from elsewhere are ignored', async () => {
    const { framed, posted, send, submit, follow, open } = await editing()
    const show = follow('home')
    open()
    const draft = home('Elsewhere')
    const fromParent = draftMessage('elsewhere', draft)

    for (const origin of [
      'https://evil.example.com', 'http://cms.example.com', 'https://cms.example.com.evil.com',
      'https://cms.example.com:8443', 'null', ''
    ]) send(fromParent, origin)
    for (const source of [{ postMessage: vi.fn() }, framed, null]) send(fromParent, ORIGIN, source)
    send({ ...fromParent, protocol: 'genoacms.preview.v2' })
    send({ ...fromParent, kind: 'ready' })
    send(draftMessage(undefined, draft))
    send(draftMessage(7, draft))
    for (const data of [null, undefined, 'draft', 7]) send(data)
    await settle()
    const answer = await submit('genuine', home('Drafted'))
    await settle()

    expect(answer).toEqual(accepted('genuine'))
    expect(show.mock.calls).toEqual([[shown('Drafted')]])
    expect(posted.mock.calls).toEqual([[ready('home'), ORIGIN], [accepted('genuine'), ORIGIN]])
    expect(framed.postMessage).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it.fails('PRV-2: ready is sent for every page shown, to the origin', async () => {
    const { framed, posted, follow, open } = await editing()
    follow('home')
    follow('home')
    expect(posted).not.toHaveBeenCalled()

    open()
    follow('about')

    expect(posted.mock.calls).toEqual([[ready('home'), ORIGIN], [ready('about'), ORIGIN]])
    follow('home')
    expect(posted.mock.calls.slice(2)).toEqual([[ready('home'), ORIGIN]])

    follow('news').unfollow()
    follow('news')
    expect(posted.mock.calls.slice(3)).toEqual([[ready('news'), ORIGIN], [ready('news'), ORIGIN]])
    expect(framed.postMessage).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it.fails('PRV-2: a second preview replaces the channel', async () => {
    const { posted, send, submit, follow, open } = await editing()
    const show = follow('home')
    open()
    await submit('first', home('First'))

    open(OTHER_ORIGIN)

    expect(show.mock.calls).toEqual([[shown('First')], [undefined]])
    expect(posted).toHaveBeenLastCalledWith(ready('home'), OTHER_ORIGIN)

    send(draftMessage('former', home('Former', { signedAt: LATER })), ORIGIN)
    await settle()
    await submit('second', home('Second', { signedAt: EARLIER }), OTHER_ORIGIN)
    await settle()

    expect(show.mock.calls).toEqual([[shown('First')], [undefined], [shown('Second')]])
    expect(posted.mock.calls).toEqual([
      [ready('home'), ORIGIN],
      [accepted('first'), ORIGIN],
      [ready('home'), OTHER_ORIGIN],
      [accepted('second'), OTHER_ORIGIN]
    ])
  }, SIGNING_MS)

  it.fails('PRV-2: the close function of a replaced channel does nothing', async () => {
    const { submit, follow, open } = await editing()
    const show = follow('home')
    const closeFirst = open()
    open(OTHER_ORIGIN)
    await submit('first', home('First'), OTHER_ORIGIN)

    closeFirst()

    expect(await submit('next', home('Next', { signedAt: LATER }), OTHER_ORIGIN)).toEqual(accepted('next'))
    expect(show.mock.calls).toEqual([[shown('First')], [shown('Next')]])
  }, SIGNING_MS)

  it.fails('PRV-2: a new listener gets the held draft at once', async () => {
    const { posted, submit, follow, open } = await editing()
    follow('home')
    open()
    await submit('one', home('Drafted'))
    posted.mockClear()

    const late = follow('home')
    const other = follow('about')

    expect(late.mock.calls).toEqual([[shown('Drafted')]])
    expect(other).not.toHaveBeenCalled()
    expect(posted.mock.calls).toEqual([[ready('home'), ORIGIN], [ready('about'), ORIGIN]])
  }, SIGNING_MS)

  it.fails('PRV-2: closing discards the draft', async () => {
    const { posted, send, submit, follow, open } = await editing()
    const show = follow('home')
    const other = follow('about')
    const close = open()
    await submit('first', home('First'))
    const sent = posted.mock.calls.length

    close()
    send(draftMessage('after', home('After', { signedAt: LATER })))
    const late = follow('home')
    await settle()

    expect(show.mock.calls).toEqual([[shown('First')], [undefined]])
    expect(late).not.toHaveBeenCalled()
    expect(other).not.toHaveBeenCalled()
    expect(posted).toHaveBeenCalledTimes(sent)
  }, SIGNING_MS)

  it.fails('PRV-2, PRV-3: a draft resolving at close is dropped', async () => {
    const reopenings: Array<[string, (open: (origin?: string) => () => void, close: () => void) => void]> = [
      ['closed', (_open, close) => close()],
      ['replaced', open => { open(OTHER_ORIGIN) }]
    ]

    for (const [how, leave] of reopenings) {
      const gated = gatedAt(pathOf(HERO))
      const { posted, send, follow, open } = await editing({ storage: gated.storage })
      const show = follow('home')
      const close = open()
      send(draftMessage('slow', home('Slow')))
      await gated.requested()

      leave(open, close)
      gated.release()
      await settle()

      expect(show, how).not.toHaveBeenCalled()
      expect(posted.mock.calls.filter(([message]) => message.kind !== 'ready'), how).toEqual([])
    }
  }, SIGNING_MS)
})

describe('showing a draft', () => {
  it.fails('PRV-3, FJ2a: an accepted draft reaches every listener of its page', async () => {
    const { posted, submit, follow, open } = await editing()
    const first = follow('home')
    const second = follow('home')
    const other = follow('about')
    open()

    const answer = await submit('one', home('Drafted'))

    expect(answer).toEqual(accepted('one'))
    expect(first.mock.calls).toEqual([[shown('Drafted')]])
    expect(second.mock.calls).toEqual([[shown('Drafted')]])
    expect(other).not.toHaveBeenCalled()
    expect(posted).toHaveBeenLastCalledWith(accepted('one'), ORIGIN)
    expect(Math.max(first.mock.invocationCallOrder[0], second.mock.invocationCallOrder[0]))
      .toBeLessThan(posted.mock.invocationCallOrder.at(-1)!)
  }, SIGNING_MS)

  it.fails('PRV-3, RSL-3, FJ2a: a draft resolves its documents with the hoisted resolvers', async () => {
    const ada = { name: 'Ada' }
    const requested: string[] = []
    const authors = async (id: string) => { requested.push(id); return ada }
    const { submit, follow, open } = await editing({ documents: { authors } })
    const show = follow('home')
    open()

    expect(await submit('one', signedDraft(bylineTree('a1')))).toEqual(accepted('one'))

    expect(requested).toEqual(['a1'])
    expect(show).toHaveBeenCalledTimes(1)
    expect(show.mock.calls[0][0].root.values).toEqual({ authors: [ada] })
    expect(show.mock.calls[0][0].root.values.authors[0]).toBe(ada)
  }, SIGNING_MS)

  it.fails('PRV-3: a draft is kept nowhere', async () => {
    const served = bucket()
    const { genoa, submit, follow, open } = await editing({ storage: keys.recordingSource(served).source })
    const touched = watchedStores()
    follow('home')
    open()
    expect(await submit('one', home('Drafted'))).toEqual(accepted('one'))

    expect(await genoa.page('home')).toMatchObject({ ok: false, name: 'home', kind: 'absent' })
    served[pageTreePath('home')] = signed(TREE_DOCUMENT, heroTree('Published'))
    expect(await genoa.page('home')).toEqual(shown('Published'))
    expect(touched).toEqual([])
  }, SIGNING_MS)

  it.fails('PRV-3, FJ2b: a draft of a page not shown is refused', async () => {
    const { source, reads } = keys.recordingSource(bucket())
    const { posted, submit, follow, open } = await editing({ storage: source })
    const other = follow('about')
    open()

    const answer = await submit('one', home('Drafted'))

    expect(answer).toEqual(refused('one', "preview-page-not-shown: 'home'"))
    expect(posted).toHaveBeenLastCalledWith(answer, ORIGIN)
    expect(reads).not.toContain(pathOf(HERO))
    expect(other).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it.fails('PRV-3, FJ2b: an older draft never replaces a newer one', async () => {
    const { submit, follow, open } = await editing()
    const show = follow('home')
    open()
    await submit('newer', home('Newer', { signedAt: LATER }))

    const answer = await submit('older', home('Older'))

    expect(answer).toEqual(refused('older', "preview-draft-superseded: 'home'"))
    expect(show.mock.calls).toEqual([[shown('Newer')]])
  }, SIGNING_MS)

  it.fails('PRV-3: a draft signed at the same time replaces the shown one', async () => {
    const { submit, follow, open } = await editing()
    const show = follow('home')
    open()
    await submit('first', home('First'))

    const answer = await submit('second', home('Second'))

    expect(answer).toEqual(accepted('second'))
    expect(show.mock.calls).toEqual([[shown('First')], [shown('Second')]])
  }, SIGNING_MS)

  it.fails('PRV-3: of equal drafts the one that finishes last is shown', async () => {
    const gated = gatedAt(pathOf(OLDER_HERO))
    const { send, answerTo, submit, follow, open } = await editing({ storage: gated.storage })
    const show = follow('home')
    open()
    send(draftMessage('slow', signedDraft(heroTree('Slow', OLDER_HERO))))
    await gated.requested()
    expect(await submit('quick', home('Quick'))).toEqual(accepted('quick'))

    gated.release()

    expect(await answerTo('slow')).toEqual(accepted('slow'))
    expect(show.mock.calls).toEqual([
      [shown('Quick')],
      [{ ok: true, name: 'home', root: heroRoot('Slow', OLDER_HERO) }]
    ])
  }, SIGNING_MS)

  it.fails('PRV-3: an older draft that finishes last is refused', async () => {
    const gated = gatedAt(pathOf(OLDER_HERO))
    const { send, answerTo, submit, follow, open } = await editing({ storage: gated.storage })
    const show = follow('home')
    open()
    send(draftMessage('older', signedDraft(heroTree('Older', OLDER_HERO))))
    await gated.requested()
    expect(await submit('newer', home('Newer', { signedAt: LATER }))).toEqual(accepted('newer'))

    gated.release()

    expect(await answerTo('older')).toEqual(refused('older', "preview-draft-superseded: 'home'"))
    expect(show.mock.calls).toEqual([[shown('Newer')]])
  }, SIGNING_MS)

  it.fails('PRV-3: a page unshown during resolution is refused', async () => {
    const gated = gatedAt(pathOf(HERO))
    const { send, answerTo, follow, open } = await editing({ storage: gated.storage })
    const show = follow('home')
    open()
    send(draftMessage('slow', home('Slow')))
    await gated.requested()

    show.unfollow()
    gated.release()

    expect(await answerTo('slow')).toEqual(refused('slow', "preview-page-not-shown: 'home'"))
    expect(show).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it.fails('PRV-3: the time is forgotten with the last listener', async () => {
    const { submit, follow, open } = await editing()
    const first = follow('home')
    const second = follow('home')
    open()
    await submit('newer', home('Newer', { signedAt: LATER }))

    first.unfollow()
    expect(await submit('kept', home('Older'))).toEqual(refused('kept', "preview-draft-superseded: 'home'"))
    second.unfollow()
    const third = follow('home')

    expect(await submit('older', home('Older'))).toEqual(accepted('older'))
    expect(third.mock.calls).toEqual([[shown('Older')]])
  }, SIGNING_MS)

  it.fails('PRV-3, FJ2b: a draft that does not verify is refused', async () => {
    const genuine = home('Drafted')
    const cases: Array<[string, unknown, string]> = [
      [
        'tree', signed(TREE_DOCUMENT, heroTree('Drafted')),
        'envelope-wrong-type: expected genoacms.pageDraft.v1, found genoacms.pageTree.v1'
      ],
      ['altered', { ...genuine, payload: { ...genuine.payload as object, signedAt: LATER } }, 'envelope-signature-invalid'],
      ['unflagged', home('Drafted', { draft: false }), 'page-draft-malformed: draft'],
      ['unsigned', (genuine as { payload: unknown }).payload, 'not-an-envelope'],
      ['missing', undefined, 'not-an-envelope']
    ]
    const { posted, submit, follow, open } = await editing()
    const show = follow('home')
    open()

    for (const [id, draft, reason] of cases) {
      expect(await submit(id, draft), id).toEqual(refused(id, reason))
      expect(posted).toHaveBeenLastCalledWith(refused(id, reason), ORIGIN)
    }
    expect(show).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it.fails('PRV-3, FJ2b: a draft that cannot be resolved changes nothing', async () => {
    const unpublished = { component: 'Ghost', type: 'prebuilt', data: {} }
    const { submit, follow, open } = await editing()
    const show = follow('home')
    open()
    await submit('first', home('First'))

    const answer = await submit('broken', signedDraft(unpublished, { signedAt: LATEST }))

    expect(answer).toEqual(refused('broken', expect.stringMatching(/^node-unpublished: /)))
    expect(show.mock.calls).toEqual([[shown('First')]])
    expect(await submit('next', home('Next', { signedAt: LATER }))).toEqual(accepted('next'))
  }, SIGNING_MS)

  it.fails('PRV-3, FJ2b: a draft using an unregistered component is refused', async () => {
    const { submit, follow, open } = await editing({ components: { Byline: () => null } })
    const show = follow('home')
    open()

    const answer = await submit('one', home('Drafted'))

    expect(answer).toEqual(refused('one', expect.stringMatching(/^component-not-supplied: .*'Hero'/)))
    expect(show).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it.fails('PRV-3: unreachable storage is answered as such', async () => {
    const path = pathOf(HERO)
    const { source } = keys.recordingSource(bucket())
    const storage: Source = {
      read: async asked => {
        if (asked === path) throw new UnreachableError('fetch-failed', `${path}: HTTP 503`)
        return await source.read(asked)
      }
    }
    const authors = async () => { throw new UnreachableError('database-down', 'no route') }
    const { submit, follow, open } = await editing({ storage, documents: { authors } })
    const show = follow('home')
    open()

    expect(await submit('publication', home('Drafted')))
      .toEqual(refused('publication', `fetch-failed: ${path}: HTTP 503`))
    expect(await submit('document', signedDraft(bylineTree('a1'))))
      .toEqual(refused('document', 'resolver-failed: authors/a1: database-down: no route'))
    expect(show).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it.fails('PRV-3: a key manifest that cannot be re-read is answered as unreachable', async () => {
    const outage = new UnreachableError('fetch-failed', `${keys.MANIFEST_PATH}: HTTP 503`)
    const { source } = keys.recordingSource(bucket())
    let down = false
    const storage: Source = {
      read: async path => {
        if (down && path === keys.MANIFEST_PATH) throw outage
        return await source.read(path)
      }
    }
    const { submit, follow, open } = await editing({ storage })
    const show = follow('home')
    open()

    down = true
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 })

    expect(await submit('one', home('Drafted')))
      .toEqual(refused('one', `fetch-failed: ${keys.MANIFEST_PATH}: HTTP 503`))
    expect(show).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it.fails('PRV-3: an unexpected error is answered and logged', async () => {
    const bug = new TypeError('resolver bug')
    const authors = async () => { throw bug }
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { submit, follow, open } = await editing({ documents: { authors } })
    const show = follow('home')
    open()

    const answer = await submit('one', signedDraft(bylineTree('a1')))

    expect(answer).toEqual(refused('one', 'preview-failed: TypeError: resolver bug'))
    expect(logged.mock.calls.flat()).toContain(bug)
    expect(show).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it.fails('PRV-3: a throwing listener does not stop the others', async () => {
    const bug = new Error('listener bug')
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { genoa, submit, follow, open } = await editing()
    genoa.ondraft('home', () => { throw bug })
    const second = follow('home')
    const close = open()

    const answer = await submit('one', home('Drafted'))

    expect(answer).toEqual(accepted('one'))
    expect(second.mock.calls).toEqual([[shown('Drafted')]])
    expect(logged.mock.calls.flat()).toContain(bug)
    close()
    expect(second).toHaveBeenLastCalledWith(undefined)
  }, SIGNING_MS)
})
