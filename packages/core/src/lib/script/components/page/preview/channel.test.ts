import { describe, it, expect, vi, beforeEach } from 'vitest'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

type PreviewStatus =
  | { kind: 'quiet' }
  | { kind: 'unavailable', reason: string }
  | { kind: 'refused', reason: string }

interface SavedPageDraft {
  envelope: Parsed
  signedAt: number
  built: boolean
}

interface EditorChannel {
  opened: (draft: SavedPageDraft) => void
  saved: (draft: SavedPageDraft) => void
  unavailable: (reason: string) => void
  close: () => void
}

type OpenEditorChannel = (options: Parsed, held?: SavedPageDraft) => EditorChannel

const ORIGIN = 'https://site.example'
const OTHER_ORIGIN = 'https://moved.example'
const PROTOCOL = 'genoacms.preview.v1'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const draftSignedAt = (signedAt: number, built = false): SavedPageDraft => ({
  envelope: {
    alg: 'ML-DSA-65',
    keyId: 'key',
    type: 'genoacms.pageDraft.v1',
    payload: { draft: true, name: 'home', signedAt, root: { component: 'Hero', type: 'prebuilt', data: {} } },
    signature: 'c2lnbmF0dXJl'
  },
  signedAt,
  built
})

let host: EventTarget
let frame: { postMessage: ReturnType<typeof vi.fn> }
let onstatus: ReturnType<typeof vi.fn<(status: PreviewStatus) => void>>

beforeEach(() => {
  host = new EventTarget()
  frame = { postMessage: vi.fn() }
  onstatus = vi.fn<(status: PreviewStatus) => void>()
})

const open = async (origin = ORIGIN, held?: SavedPageDraft): Promise<EditorChannel> => {
  const { openEditorChannel } = await importModule<{ openEditorChannel: OpenEditorChannel }>('#lib/script/components/page/preview/channel.js')
  return openEditorChannel({ page: 'home', origin, host, frame: () => frame, onstatus }, held)
}

const receive = (data: unknown, { origin = ORIGIN, source = frame as unknown } = {}): void => {
  host.dispatchEvent(Object.assign(new Event('message'), { data, origin, source }))
}

const ready = (page = 'home'): Parsed => ({ protocol: PROTOCOL, kind: 'ready', page })
const accepted = (id: string): Parsed => ({ protocol: PROTOCOL, kind: 'accepted', id })
const refused = (id: string, reason: string): Parsed => ({ protocol: PROTOCOL, kind: 'refused', id, reason })

const posted = (origin = ORIGIN): Parsed[] => frame.postMessage.mock.calls.map(([message, target]) => {
  expect(target).toBe(origin)
  return message
})
const latestId = (): string => posted().at(-1).id
const status = (): PreviewStatus => onstatus.mock.lastCall?.[0] ?? { kind: 'quiet' }

describe('the editor\'s preview channel', () => {
  it('DRF-3, NJ9a: an opening draft that differs is posted to the frame\'s origin', async () => {
    const channel = await open()
    const draft = draftSignedAt(1)

    channel.opened(draft)

    expect(posted()).toEqual([{ protocol: PROTOCOL, kind: 'draft', id: expect.stringMatching(UUID), draft: draft.envelope }])
  })

  it('DRF-3: an opening draft of the built contents is neither posted nor held', async () => {
    const channel = await open()

    channel.opened(draftSignedAt(1, true))
    receive(ready())

    expect(posted()).toEqual([])
  })

  it('DRF-3, NJ9a: a saved draft is posted even when its contents were built', async () => {
    const channel = await open()
    const draft = draftSignedAt(1, true)

    channel.saved(draft)

    expect(posted().map(message => message.draft)).toEqual([draft.envelope])
  })

  it('DRF-3, NJ9a: every ready of the page is answered with the held draft', async () => {
    const channel = await open()
    const draft = draftSignedAt(1)
    channel.saved(draft)
    frame.postMessage.mockClear()

    for (let count = 0; count < 4; count++) receive(ready())

    expect(posted().map(message => message.draft)).toEqual(Array(4).fill(draft.envelope))
    expect(new Set(posted().map(message => message.id)).size).toBe(4)
  })

  it('DRF-3: a ready of another page is not answered', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))
    frame.postMessage.mockClear()

    receive(ready('about'))

    expect(posted()).toEqual([])
  })

  it('DRF-3: a ready before any draft is not answered', async () => {
    await open()

    receive(ready())

    expect(posted()).toEqual([])
  })

  it('DRF-3: a draft signed earlier never replaces the held one', async () => {
    const channel = await open()
    const newer = draftSignedAt(2)
    channel.saved(newer)
    frame.postMessage.mockClear()

    channel.saved(draftSignedAt(1))
    expect(posted()).toEqual([])

    receive(ready())
    expect(posted().map(message => message.draft)).toEqual([newer.envelope])
  })

  it('DRF-3: messages from elsewhere are ignored', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))
    frame.postMessage.mockClear()
    const statuses = onstatus.mock.calls.length

    receive(ready(), { source: { postMessage: vi.fn() } })
    receive(ready(), { origin: OTHER_ORIGIN })
    receive(ready(), { origin: `${ORIGIN}/` })
    receive({ ...ready(), protocol: 'genoacms.preview.v2' })
    receive('ready')
    receive(null)

    expect(posted()).toEqual([])
    expect(onstatus).toHaveBeenCalledTimes(statuses)
  })

  it('DRF-3: a closed channel ignores messages and posts nothing', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))
    frame.postMessage.mockClear()

    channel.close()
    receive(ready())
    channel.saved(draftSignedAt(2))

    expect(posted()).toEqual([])
  })

  it('DRF-3: a channel for a new origin starts with the held draft', async () => {
    const draft = draftSignedAt(1)
    const first = await open()
    first.saved(draft)
    first.close()
    frame.postMessage.mockClear()

    await open(OTHER_ORIGIN, draft)
    receive(ready(), { origin: OTHER_ORIGIN })

    expect(posted(OTHER_ORIGIN).map(message => message.draft)).toEqual([draft.envelope])
  })
})

describe('what the channel says about the preview', () => {
  it('DRF-4, NJ9b: a refusal of the latest draft is shown', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))

    receive(refused(latestId(), 'node-unpublished: Hero'))

    expect(status()).toEqual({ kind: 'refused', reason: 'node-unpublished: Hero' })
  })

  it('DRF-4: an acceptance of the latest draft shows nothing', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))
    receive(refused(latestId(), 'node-unpublished: Hero'))
    receive(ready())

    receive(accepted(latestId()))

    expect(status()).toEqual({ kind: 'quiet' })
  })

  it('DRF-4: an answer to an earlier draft changes nothing', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))
    const earlier = latestId()
    channel.saved(draftSignedAt(2))
    expect(latestId()).not.toBe(earlier)

    receive(refused(earlier, 'superseded'))

    expect(status()).toEqual({ kind: 'quiet' })
  })

  it('DRF-4, NJ9b: an unavailable draft is shown', async () => {
    const channel = await open()

    channel.unavailable('pages/slot-under-minimum: n: s needs at least 1 items')

    expect(status()).toEqual({ kind: 'unavailable', reason: 'pages/slot-under-minimum: n: s needs at least 1 items' })
  })

  it('DRF-4: obtaining a draft clears what was shown', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))
    receive(refused(latestId(), 'node-unpublished: Hero'))
    expect(status()).toMatchObject({ kind: 'refused' })

    channel.saved(draftSignedAt(2))

    expect(status()).toEqual({ kind: 'quiet' })
  })

  it('DRF-4: an answer before any draft was posted changes nothing', async () => {
    await open()

    receive({ protocol: PROTOCOL, kind: 'refused', reason: 'superseded' })

    expect(onstatus).not.toHaveBeenCalled()
  })

  it('DRF-3: without a frame no message is read', async () => {
    const { openEditorChannel } = await importModule<{ openEditorChannel: OpenEditorChannel }>('#lib/script/components/page/preview/channel.js')
    openEditorChannel({ page: 'home', origin: ORIGIN, host, frame: () => null, newId: () => 'id', onstatus }, draftSignedAt(1))

    receive(ready(), { source: null })
    receive(refused('id', 'superseded'), { source: null })

    expect(onstatus).not.toHaveBeenCalled()
  })

  it('DRF-4: an answer to a draft posted before an unavailable one changes nothing', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))
    const unavailable = { kind: 'unavailable', reason: 'slot' }
    channel.unavailable('slot')

    receive(accepted(latestId()))
    expect(status()).toEqual(unavailable)
    receive(refused(latestId(), 'superseded'))
    expect(status()).toEqual(unavailable)

    const earlier = latestId()
    receive(ready())
    expect(latestId()).not.toBe(earlier)
    receive(accepted(latestId()))
    expect(status()).toEqual(unavailable)
  })
})
