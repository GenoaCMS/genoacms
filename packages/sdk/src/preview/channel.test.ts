import { describe, it, expect, vi, afterEach } from 'vitest'
import { JSDOM } from 'jsdom'
import { UnreachableError, compositionTreePath, type Source } from '../verify/client.js'
import { hoistGenoa } from '../index.js'
import * as keys from '../../test/keyManifests.js'
import {
  SIGNED_AT, TREE_DOCUMENT, root, HERO, OLDER_HERO, pathOf, heroTree, bylineTree, heroRoot, signed,
  delegatedDraft, signedGrant, GRANT_TTL_MS, bucket
} from '../../test/drafts.js'

/** SDK.PREVIEW-2, SDK.PREVIEW-3, SDK.PREVIEW-4, SDK.PREVIEW-5: the window channel a composition editor posts delegated drafts to, with real signatures. */

const signedDraft = (tree: unknown, over: Record<string, unknown> = {}) => delegatedDraft(tree, over)

let grantInUse: ReturnType<typeof signedGrant> | undefined
/** One live grant for the file, so verifying it once serves every draft (SDK.PREVIEW-4). */
const liveGrant = () => grantInUse ??= signedGrant({ issuedAt: Date.now() - 1_000, expiresAt: Date.now() + GRANT_TTL_MS })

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

const draftMessage = (id: unknown, draft: unknown, grant: unknown = liveGrant()) => ({ protocol: PROTOCOL, kind: 'draft', id, draft, grant })
const ready = (composition: string) => ({ protocol: PROTOCOL, kind: 'ready', composition })
const accepted = (id: string) => ({ protocol: PROTOCOL, kind: 'accepted', id })
const refused = (id: string, reason: unknown) => ({ protocol: PROTOCOL, kind: 'refused', id, reason })

const shown = (title: string) => ({ ok: true, name: 'home', root: heroRoot(title) })

const home = (title: string, over: Record<string, unknown> = {}) => signedDraft(heroTree(title), over)

const settle = async (): Promise<void> => await new Promise(resolve => setTimeout(resolve, SETTLE_MS))

interface Hoisting {
  storage?: Source
  components?: Record<string, unknown>
  runtimes?: Record<string, unknown>
  documents?: Record<string, (id: string) => Promise<unknown>>
}

const hoisted = async (
  { storage = keys.recordingSource(bucket()).source, components = COMPONENTS, documents, runtimes }: Hoisting = {}
) => await hoistGenoa({ rootPublicKey: root.publicKey, storage, components, documents, runtimes } as never) as any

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
  const submit = async (id: string, draft: unknown, origin: string = ORIGIN, grant?: unknown) => {
    send(draftMessage(id, draft, grant ?? liveGrant()), origin)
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
  it('SDK.PREVIEW-2: an origin that is not one is refused', async () => {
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

  it('SDK.PREVIEW-2: without a window nothing happens', async () => {
    vi.stubGlobal('window', undefined)
    const genoa = await hoisted()
    const unfollow = genoa.ondraft('home', vi.fn())

    const close = genoa.preview({ origin: ORIGIN })

    expect(close).toBeTypeOf('function')
    expect(() => { close(); unfollow() }).not.toThrow()
  }, SIGNING_MS)

  it('SDK.PREVIEW-2: an invalid origin throws without a window too', async () => {
    vi.stubGlobal('window', undefined)
    const genoa = await hoisted()

    expect(() => genoa.preview({ origin: '*' })).toThrow(ORIGIN_ERROR)
  }, SIGNING_MS)

  it('SDK.PREVIEW-2: a call that throws leaves the open channel working', async () => {
    const { submit, follow, open } = await editing()
    const show = follow('home')
    open()
    await submit('first', home('First'))

    expect(() => open('*')).toThrow(ORIGIN_ERROR)

    expect(await submit('next', home('Next', { signedAt: LATER }))).toEqual(accepted('next'))
    expect(show.mock.calls).toEqual([[shown('First')], [shown('Next')]])
  }, SIGNING_MS)

  it('SDK.PREVIEW-2: without a parent window nothing is listened to', async () => {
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

  it('SDK.PREVIEW-2: messages from elsewhere are ignored', async () => {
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

  it('SDK.PREVIEW-2: ready is sent for every composition shown, to the origin', async () => {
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

  it('SDK.PREVIEW-2: a second preview replaces the channel', async () => {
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

  it('SDK.PREVIEW-2: the close function of a replaced channel does nothing', async () => {
    const { submit, follow, open } = await editing()
    const show = follow('home')
    const closeFirst = open()
    open(OTHER_ORIGIN)
    await submit('first', home('First'), OTHER_ORIGIN)

    closeFirst()

    expect(await submit('next', home('Next', { signedAt: LATER }), OTHER_ORIGIN)).toEqual(accepted('next'))
    expect(show.mock.calls).toEqual([[shown('First')], [shown('Next')]])
  }, SIGNING_MS)

  it('SDK.PREVIEW-2: a new listener gets the held draft at once', async () => {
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

  it('SDK.PREVIEW-2: closing discards the draft', async () => {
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

  it('SDK.PREVIEW-2, SDK.PREVIEW-3: a draft resolving at close is dropped', async () => {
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
  it('SDK.PREVIEW-3, SDK.J-2a: an accepted draft reaches every listener of its composition', async () => {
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

  it('SDK.PREVIEW-3, SDK.RESOLVE-3, SDK.J-2a: a draft resolves its documents with the hoisted resolvers', async () => {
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

  it('SDK.PREVIEW-3, SDK.RESOLVE-5: a draft gets the builds of the hoisted runtimes', async () => {
    const pixels = {
      ...HERO,
      uid: 'pixels',
      name: 'Pixels',
      type: 'dynamic',
      attributes: { related: { uid: 'related', name: 'related', schema: { title: 'Related' } } },
      attributeOrder: ['related'],
      executables: [{
        platform: 'wasm', executableCode: 'AGFzbQEAAAA=', encoding: 'base64', platformBound: false, compiledAt: 1,
        ceilings: { maxFuel: 1, maxDepth: 1, maxAllocation: 1 }
      }]
    }
    const storage = keys.recordingSource({ ...bucket(), [pathOf(pixels)]: signed('genoacms.componentPublication.v1', pixels) }).source
    const { submit, follow, open } = await editing({ storage, runtimes: { wasm: () => null } })
    const show = follow('home')
    open()

    const tree = { component: 'Pixels', type: 'dynamic', uid: pixels.uid, publicationId: pixels.publicationId, data: { Related: [{ collection: 'authors', id: 'a1' }] } }
    expect(await submit('one', signedDraft(tree))).toEqual(accepted('one'))

    const { executable, values } = show.mock.calls[0][0].root
    expect(executable.platform).toBe('wasm')
    expect(values).toEqual([[{ collection: 'authors', id: 'a1' }]])
  }, SIGNING_MS)

  it('SDK.PREVIEW-3: a draft is kept nowhere', async () => {
    const served = bucket()
    const { genoa, submit, follow, open } = await editing({ storage: keys.recordingSource(served).source })
    const touched = watchedStores()
    follow('home')
    open()
    expect(await submit('one', home('Drafted'))).toEqual(accepted('one'))

    expect(await genoa.composition('home')).toMatchObject({ ok: false, name: 'home', kind: 'absent' })
    served[compositionTreePath('home')] = signed(TREE_DOCUMENT, heroTree('Published'))
    expect(await genoa.composition('home')).toEqual(shown('Published'))
    expect(touched).toEqual([])
  }, SIGNING_MS)

  it('SDK.PREVIEW-3, SDK.J-2b: a draft of a composition not shown is refused', async () => {
    const { source, reads } = keys.recordingSource(bucket())
    const { posted, submit, follow, open } = await editing({ storage: source })
    const other = follow('about')
    open()

    const answer = await submit('one', home('Drafted'))

    expect(answer).toEqual(refused('one', "preview-composition-not-shown: 'home'"))
    expect(posted).toHaveBeenLastCalledWith(answer, ORIGIN)
    expect(reads).not.toContain(pathOf(HERO))
    expect(other).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it('SDK.PREVIEW-3, SDK.J-2b: an older draft never replaces a newer one', async () => {
    const { submit, follow, open } = await editing()
    const show = follow('home')
    open()
    await submit('newer', home('Newer', { signedAt: LATER }))

    const answer = await submit('older', home('Older'))

    expect(answer).toEqual(refused('older', "preview-draft-superseded: 'home'"))
    expect(show.mock.calls).toEqual([[shown('Newer')]])
  }, SIGNING_MS)

  it('SDK.PREVIEW-3: a draft signed at the same time replaces the shown one', async () => {
    const { submit, follow, open } = await editing()
    const show = follow('home')
    open()
    await submit('first', home('First'))

    const answer = await submit('second', home('Second'))

    expect(answer).toEqual(accepted('second'))
    expect(show.mock.calls).toEqual([[shown('First')], [shown('Second')]])
  }, SIGNING_MS)

  it('SDK.PREVIEW-3: of equal drafts the one that finishes last is shown', async () => {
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

  it('SDK.PREVIEW-3: an older draft that finishes last is refused', async () => {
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

  it('SDK.PREVIEW-3: a composition unshown during resolution is refused', async () => {
    const gated = gatedAt(pathOf(HERO))
    const { send, answerTo, follow, open } = await editing({ storage: gated.storage })
    const show = follow('home')
    open()
    send(draftMessage('slow', home('Slow')))
    await gated.requested()

    show.unfollow()
    gated.release()

    expect(await answerTo('slow')).toEqual(refused('slow', "preview-composition-not-shown: 'home'"))
    expect(show).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it('SDK.PREVIEW-3: the time is forgotten with the last listener', async () => {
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

  it('SDK.PREVIEW-3, SDK.J-2b: a draft that does not verify is refused', async () => {
    const genuine = home('Drafted')
    const cases: Array<[string, unknown, string]> = [
      [
        'tree', signed(TREE_DOCUMENT, heroTree('Drafted')),
        'envelope-wrong-type: expected genoacms.compositionDraft.v1, found genoacms.compositionTree.v1'
      ],
      ['altered', { ...genuine, payload: { ...genuine.payload as object, signedAt: LATER } }, 'envelope-signature-invalid'],
      ['unflagged', home('Drafted', { draft: false }), 'composition-draft-malformed: draft'],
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

  it('SDK.PREVIEW-3, SDK.J-2b: a draft that cannot be resolved changes nothing', async () => {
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

  it('SDK.PREVIEW-3, SDK.J-2b: a draft using an unregistered component is refused', async () => {
    const { submit, follow, open } = await editing({ components: { Byline: () => null } })
    const show = follow('home')
    open()

    const answer = await submit('one', home('Drafted'))

    expect(answer).toEqual(refused('one', expect.stringMatching(/^component-not-supplied: .*'Hero'/)))
    expect(show).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it('SDK.PREVIEW-3: unreachable storage is answered as such', async () => {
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

  it('SDK.PREVIEW-3: a key manifest that cannot be re-read is answered as unreachable', async () => {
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

  it('SDK.PREVIEW-3: an unexpected error is answered and logged', async () => {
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

  it('SDK.PREVIEW-3: a throwing listener does not stop the others', async () => {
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

describe('caching across live drafts', () => {
  it('SDK.PREVIEW-2, SDK.PREVIEW-3, SDK.PREVIEW-4: second live draft makes zero storage or document resolver reads', async () => {
    const requested: string[] = []
    const authors = async (id: string) => { requested.push(id); return { name: id } }
    const { source, reads } = keys.recordingSource(bucket())
    const { submit, follow, open } = await editing({ storage: source, documents: { authors } })
    follow('home')
    open()

    expect(await submit('first', home('First'))).toEqual(accepted('first'))
    expect(await submit('first-byline', signedDraft(bylineTree('a1'), { signedAt: LATER }))).toEqual(accepted('first-byline'))
    const readsAfterFirst = reads.length
    const documentsAfterFirst = requested.length

    expect(await submit('second', home('Second', { signedAt: LATEST }))).toEqual(accepted('second'))
    expect(await submit('second-byline', signedDraft(bylineTree('a1'), { signedAt: LATEST + 1_000 }))).toEqual(accepted('second-byline'))

    expect(reads.length).toBe(readsAfterFirst)
    expect(requested).toHaveLength(documentsAfterFirst)
    expect(requested).toEqual(['a1'])
  }, SIGNING_MS)

  it('SDK.PREVIEW-3: a draft refused for its grant leaves the shown composition unchanged', async () => {
    const { submit, follow, open } = await editing()
    const show = follow('home')
    open()
    await submit('first', home('First'))
    const expired = signedGrant({ issuedAt: SIGNED_AT, expiresAt: SIGNED_AT + GRANT_TTL_MS })

    const answer = await submit('late', home('Late'), ORIGIN, expired)

    expect(answer).toEqual(refused('late', 'preview-grant-expired'))
    expect(show.mock.calls).toEqual([[shown('First')]])
  }, SIGNING_MS)
})

describe('selecting a node in the preview', () => {
  const RECT = { x: 10, y: 20, left: 10, top: 20, width: 100, height: 50, right: 110, bottom: 70 }

  const withRect = (element: Element, rect: Record<string, number>): void => {
    Object.assign(element, { getBoundingClientRect: () => ({ ...rect, toJSON: () => rect }) })
  }

  /** A DOM the inspector measures and listens on, in a framed window (SDK.PREVIEW-5). */
  const inspecting = async (html: string, hoisting: Hoisting = {}) => {
    const dom = new JSDOM(`<!doctype html><body>${html}</body>`)
    const { window: view } = dom
    const observers: Array<{ observe: ReturnType<typeof vi.fn>, disconnect: ReturnType<typeof vi.fn>, callback: () => void }> = []
    class ObservingResizes {
      observe = vi.fn()
      disconnect = vi.fn()
      unobserve = vi.fn()
      constructor (readonly callback: () => void) { observers.push(this) }
    }
    Object.assign(view.Element.prototype, { scrollIntoView: vi.fn() })
    const framed = Object.assign(framedWindow(), {
      document: view.document,
      getComputedStyle: view.getComputedStyle.bind(view),
      requestAnimationFrame: (callback: () => void) => setTimeout(callback, 0)
    })
    vi.stubGlobal('window', framed)
    vi.stubGlobal('document', view.document)
    vi.stubGlobal('getComputedStyle', view.getComputedStyle.bind(view))
    vi.stubGlobal('MutationObserver', view.MutationObserver)
    vi.stubGlobal('ResizeObserver', ObservingResizes)
    vi.stubGlobal('requestAnimationFrame', framed.requestAnimationFrame)
    const genoa = await hoisted(hoisting)
    const send = (data: unknown): void => { framed.dispatchEvent(messageEvent(data, ORIGIN, framed.parent)) }
    const overlays = (): HTMLElement[] =>
      [...view.document.querySelectorAll<HTMLElement>('[style*="fixed"]')].filter(element => element.style.position === 'fixed')
    const framing = (rect: Record<string, number>): boolean =>
      overlays().some(overlay => overlay.style.left === `${rect.left}px` && overlay.style.top === `${rect.top}px` &&
        overlay.style.width === `${rect.width}px` && overlay.style.height === `${rect.height}px`)
    const selected = (): unknown[] => framed.parent.postMessage.mock.calls.map(([message]) => message).filter(message => message.kind === 'select')
    return { dom: view, genoa, framed, send, overlays, framing, observers, selected }
  }

  const select = (composition: string, nodeUid: string) => ({ protocol: PROTOCOL, kind: 'select', composition, nodeUid })
  const highlight = (composition: string, nodeUid: string | null) => ({ protocol: PROTOCOL, kind: 'highlight', composition, nodeUid })

  it('SDK.PREVIEW-5: capture-phase click posts select before component handler', async () => {
    const { dom, genoa, framed, send, selected } = await inspecting('<div data-genoa-node="hero-1"><button id="inside">Buy</button></div><button id="outside">Other</button>')
    const handler = vi.fn()
    dom.document.getElementById('inside')!.addEventListener('click', handler)
    dom.document.getElementById('outside')!.addEventListener('click', handler)
    genoa.ondraft('home', vi.fn())
    genoa.preview({ origin: ORIGIN })
    send(draftMessage('one', home('Drafted')))
    await vi.waitFor(() => expect(framed.parent.postMessage).toHaveBeenCalledWith(accepted('one'), ORIGIN))

    dom.document.getElementById('inside')!.click()

    expect(handler).not.toHaveBeenCalled()
    expect(selected()).toEqual([select('home', 'hero-1')])
    expect(framed.parent.postMessage).toHaveBeenCalledWith(select('home', 'hero-1'), ORIGIN)

    dom.document.getElementById('outside')!.click()

    expect(handler).toHaveBeenCalledTimes(1)
    expect(selected()).toHaveLength(1)
  }, SIGNING_MS)

  it('SDK.PREVIEW-5, SDK.INIT-1: genoa.selectNode posts select while the channel is open and does nothing otherwise', async () => {
    const { genoa, framed, selected } = await inspecting('')

    genoa.selectNode('home', 'hero-1')
    expect(selected()).toEqual([])

    const close = genoa.preview({ origin: ORIGIN })
    genoa.selectNode('home', 'hero-1')
    expect(framed.parent.postMessage).toHaveBeenLastCalledWith(select('home', 'hero-1'), ORIGIN)

    close()
    genoa.selectNode('home', 'hero-2')
    expect(selected()).toEqual([select('home', 'hero-1')])
  }, SIGNING_MS)

  it('SDK.PREVIEW-5: the hover overlay follows the node under a resting pointer and hides when the pointer leaves', async () => {
    const { dom, genoa, framed, overlays, framing } = await inspecting(
      '<div data-genoa-node="hero-1" id="first"></div><div data-genoa-node="hero-2" id="second"></div>'
    )
    const first = dom.document.getElementById('first')!
    const second = dom.document.getElementById('second')!
    const scrolled = { ...RECT, top: 5, y: 5, bottom: 55 }
    const next = { ...RECT, top: 25, y: 25, bottom: 75 }
    withRect(first, RECT)
    withRect(second, next)
    const elementFromPoint = vi.fn(() => first)
    Object.assign(dom.document, { elementFromPoint })
    genoa.preview({ origin: ORIGIN })
    const scroll = (): void => { framed.dispatchEvent(new Event('scroll')) }

    first.dispatchEvent(new dom.MouseEvent('pointermove', { bubbles: true, clientX: 15, clientY: 30 }))
    expect(framing(RECT)).toBe(true)

    withRect(first, scrolled)
    scroll()
    await vi.waitFor(() => expect(framing(scrolled)).toBe(true))

    elementFromPoint.mockReturnValue(second)
    scroll()
    await vi.waitFor(() => expect(framing(next)).toBe(true))
    expect(elementFromPoint).toHaveBeenLastCalledWith(15, 30)

    dom.document.documentElement.dispatchEvent(new dom.MouseEvent('pointerleave'))
    expect(overlays().every(overlay => overlay.style.display === 'none')).toBe(true)

    scroll()
    await settle()
    expect(overlays().every(overlay => overlay.style.display === 'none')).toBe(true)
  }, SIGNING_MS)

  it('SDK.PREVIEW-5: highlight descends through nested display:contents boxes, survives draft remount, and cleans up on close', async () => {
    const { dom, genoa, framed, send, overlays, framing, observers, selected } = await inspecting(
      '<div data-genoa-node="hero-1" style="display: contents"><div style="display: contents"><span id="inner"></span></div></div>'
    )
    withRect(dom.document.getElementById('inner')!, RECT)
    genoa.ondraft('home', vi.fn())
    const close = genoa.preview({ origin: ORIGIN })
    send(draftMessage('one', home('Drafted')))
    await vi.waitFor(() => expect(framed.parent.postMessage).toHaveBeenCalledWith(accepted('one'), ORIGIN))

    send(highlight('home', 'hero-1'))
    await vi.waitFor(() => expect(framing(RECT)).toBe(true))
    expect(dom.Element.prototype.scrollIntoView).toHaveBeenCalled()
    expect(observers.length).toBeGreaterThan(0)

    const moved = { ...RECT, left: 12, top: 30, x: 12, y: 30, right: 112, bottom: 80 }
    const wrapper = dom.document.querySelector('[data-genoa-node="hero-1"]')!
    wrapper.innerHTML = '<div style="display: contents"><span id="remounted"></span></div>'
    withRect(dom.document.getElementById('remounted')!, moved)
    send(draftMessage('two', home('Remounted', { signedAt: LATER })))
    await vi.waitFor(() => expect(framing(moved)).toBe(true))

    send(highlight('about', 'hero-1'))
    send(highlight('home', 'unknown'))
    await vi.waitFor(() => expect(framing(moved)).toBe(false))

    send(highlight('home', 'hero-1'))
    await vi.waitFor(() => expect(framing(moved)).toBe(true))
    send(highlight('home', null))
    await vi.waitFor(() => expect(framing(moved)).toBe(false))

    send(highlight('home', 'hero-1'))
    await vi.waitFor(() => expect(framing(moved)).toBe(true))
    close()

    expect(overlays()).toEqual([])
    for (const observer of observers) expect(observer.disconnect).toHaveBeenCalled()
    wrapper.querySelector('span')!.dispatchEvent(new dom.MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(selected()).toEqual([])
  }, SIGNING_MS)
})

describe('observing the selection of the composition editor', () => {
  const highlight = (composition: string, nodeUid: string | null) => ({ protocol: PROTOCOL, kind: 'highlight', composition, nodeUid })
  const observed = (listener: ReturnType<typeof vi.fn>): unknown[] => listener.mock.calls.map(([nodeUid]) => nodeUid)

  it('SDK.PREVIEW-6, SDK.PREVIEW-2, SDK.J-2d: highlight messages update selectedNode and onselection before and after drafts', async () => {
    const { genoa, send, submit, open } = await editing()
    const focus = vi.fn()
    const selectedAtDraft: unknown[] = []
    genoa.onselection('home', focus)
    genoa.ondraft('home', () => { selectedAtDraft.push(genoa.selectedNode('home')) })
    open()
    expect(genoa.selectedNode('home')).toBeUndefined()

    send(highlight('home', 'n1'))
    expect(genoa.selectedNode('home')).toBe('n1')

    expect(await submit('one', home('Drafted'))).toEqual(accepted('one'))
    expect(selectedAtDraft).toEqual(['n1'])

    send(highlight('home', 'n1'))
    expect(genoa.selectedNode('home')).toBe('n1')

    send(highlight('home', null))
    expect(genoa.selectedNode('home')).toBeUndefined()

    expect(observed(focus)).toEqual(['n1', undefined])
  }, SIGNING_MS)

  it('SDK.PREVIEW-6, SDK.PREVIEW-5: selectNode does not change selectedNode without a highlight reply', async () => {
    const { genoa, open } = await editing()
    const focus = vi.fn()
    genoa.onselection('home', focus)
    open()

    genoa.selectNode('home', 'n1')

    expect(genoa.selectedNode('home')).toBeUndefined()
    expect(focus).not.toHaveBeenCalled()
  }, SIGNING_MS)

  it('SDK.PREVIEW-6, SDK.PREVIEW-2: closing or replacing the preview channel clears selection and keeps listeners', async () => {
    const { genoa, send, open } = await editing()
    const focus = vi.fn()
    genoa.onselection('home', focus)
    const close = open()
    send(highlight('home', 'n1'))
    focus.mockClear()

    close()
    expect(genoa.selectedNode('home')).toBeUndefined()
    expect(observed(focus)).toEqual([undefined])

    open()
    send(highlight('home', 'n2'))
    expect(genoa.selectedNode('home')).toBe('n2')
    expect(observed(focus)).toEqual([undefined, 'n2'])

    focus.mockClear()
    open()
    expect(genoa.selectedNode('home')).toBeUndefined()
    expect(observed(focus)).toEqual([undefined])

    send(highlight('home', 'n3'))
    expect(observed(focus)).toEqual([undefined, 'n3'])
  }, SIGNING_MS)
})
