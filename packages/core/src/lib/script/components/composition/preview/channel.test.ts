import { describe, it, expect, vi, beforeEach } from 'vitest'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

type PreviewStatus =
  | { kind: 'quiet' }
  | { kind: 'unavailable', reason: string }
  | { kind: 'refused', reason: string }

interface SavedCompositionDraft {
  envelope: Parsed
  grant: Parsed
  signedAt: number
  built: boolean
}

interface EditorChannel {
  opened: (draft: SavedCompositionDraft) => void
  saved: (draft: SavedCompositionDraft) => void
  highlight: (nodeUid: string | null) => void
  unavailable: (reason: string) => void
  halted: (reason: string) => void
  close: () => void
}

type OpenEditorChannel = (options: Parsed, held?: SavedCompositionDraft) => EditorChannel

const ORIGIN = 'https://site.example'
const OTHER_ORIGIN = 'https://moved.example'
const PROTOCOL = 'genoacms.preview.v1'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const GRANT = { alg: 'ML-DSA-65', keyId: 'issuer', type: 'genoacms.previewGrant.v1', payload: { composition: 'home' }, signature: 'Z3JhbnQ=' }

const draftSignedAt = (signedAt: number, built = false): SavedCompositionDraft => ({
  grant: GRANT,
  envelope: {
    alg: 'ML-DSA-65',
    keyId: 'key',
    type: 'genoacms.compositionDraft.v1',
    payload: { draft: true, name: 'home', signedAt, root: { component: 'Hero', type: 'prebuilt', data: {} } },
    signature: 'c2lnbmF0dXJl'
  },
  signedAt,
  built
})

let host: EventTarget
let frame: { postMessage: ReturnType<typeof vi.fn> }
let onstatus: ReturnType<typeof vi.fn<(status: PreviewStatus) => void>>
let onselect: ReturnType<typeof vi.fn<(nodeUid: string) => void>>

beforeEach(() => {
  host = new EventTarget()
  frame = { postMessage: vi.fn() }
  onstatus = vi.fn<(status: PreviewStatus) => void>()
  onselect = vi.fn<(nodeUid: string) => void>()
})

const open = async (origin = ORIGIN, held?: SavedCompositionDraft): Promise<EditorChannel> => {
  const { openEditorChannel } = await importModule<{ openEditorChannel: OpenEditorChannel }>('#lib/script/components/composition/preview/channel.js')
  return openEditorChannel({ composition: 'home', origin, host, frame: () => frame, onstatus, onselect }, held)
}

const receive = (data: unknown, { origin = ORIGIN, source = frame as unknown } = {}): void => {
  host.dispatchEvent(Object.assign(new Event('message'), { data, origin, source }))
}

const ready = (composition = 'home'): Parsed => ({ protocol: PROTOCOL, kind: 'ready', composition })
const accepted = (id: string): Parsed => ({ protocol: PROTOCOL, kind: 'accepted', id })
const refused = (id: string, reason: string): Parsed => ({ protocol: PROTOCOL, kind: 'refused', id, reason })

const posted = (origin = ORIGIN): Parsed[] => frame.postMessage.mock.calls.map(([message, target]) => {
  expect(target).toBe(origin)
  return message
})
const latestId = (): string => posted().at(-1).id
const status = (): PreviewStatus => onstatus.mock.lastCall?.[0] ?? { kind: 'quiet' }

describe('the editor\'s preview channel', () => {
  it('COMPONENTS.PREVIEW-3, COMPONENTS.J-9a: an opening draft that differs is posted to the frame\'s origin', async () => {
    const channel = await open()
    const draft = draftSignedAt(1)

    channel.opened(draft)

    expect(posted()).toEqual([{ protocol: PROTOCOL, kind: 'draft', id: expect.stringMatching(UUID), draft: draft.envelope, grant: draft.grant }])
  })

  it('COMPONENTS.PREVIEW-3: an opening draft of the built contents is neither posted nor held', async () => {
    const channel = await open()

    channel.opened(draftSignedAt(1, true))
    receive(ready())

    expect(posted()).toEqual([])
  })

  it('COMPONENTS.PREVIEW-3, COMPONENTS.J-9a: a saved draft is posted even when its contents were built', async () => {
    const channel = await open()
    const draft = draftSignedAt(1, true)

    channel.saved(draft)

    expect(posted().map(message => message.draft)).toEqual([draft.envelope])
  })

  it('COMPONENTS.PREVIEW-3, COMPONENTS.J-9a: every ready of the composition is answered with the held draft', async () => {
    const channel = await open()
    const draft = draftSignedAt(1)
    channel.saved(draft)
    frame.postMessage.mockClear()

    for (let count = 0; count < 4; count++) receive(ready())

    expect(posted().map(message => message.draft)).toEqual(Array(4).fill(draft.envelope))
    expect(new Set(posted().map(message => message.id)).size).toBe(4)
  })

  it('COMPONENTS.PREVIEW-3: a ready of another composition is not answered', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))
    frame.postMessage.mockClear()

    receive(ready('about'))

    expect(posted()).toEqual([])
  })

  it('COMPONENTS.PREVIEW-3: a ready before any draft is not answered', async () => {
    await open()

    receive(ready())

    expect(posted()).toEqual([])
  })

  it('COMPONENTS.PREVIEW-3: a draft signed earlier never replaces the held one', async () => {
    const channel = await open()
    const newer = draftSignedAt(2)
    channel.saved(newer)
    frame.postMessage.mockClear()

    channel.saved(draftSignedAt(1))
    expect(posted()).toEqual([])

    receive(ready())
    expect(posted().map(message => message.draft)).toEqual([newer.envelope])
  })

  it('COMPONENTS.PREVIEW-3: messages from elsewhere are ignored', async () => {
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

  it('COMPONENTS.PREVIEW-3: a closed channel ignores messages and posts nothing', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))
    frame.postMessage.mockClear()

    channel.close()
    receive(ready())
    channel.saved(draftSignedAt(2))

    expect(posted()).toEqual([])
  })

  it('COMPONENTS.PREVIEW-3: a channel for a new origin starts with the held draft', async () => {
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
  it('COMPONENTS.PREVIEW-4, COMPONENTS.J-9b: a refusal of the latest draft is shown', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))

    receive(refused(latestId(), 'node-unpublished: Hero'))

    expect(status()).toEqual({ kind: 'refused', reason: 'node-unpublished: Hero' })
  })

  it('COMPONENTS.PREVIEW-4: an acceptance of the latest draft shows nothing', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))
    receive(refused(latestId(), 'node-unpublished: Hero'))
    receive(ready())

    receive(accepted(latestId()))

    expect(status()).toEqual({ kind: 'quiet' })
  })

  it('COMPONENTS.PREVIEW-4: an answer to an earlier draft changes nothing', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))
    const earlier = latestId()
    channel.saved(draftSignedAt(2))
    expect(latestId()).not.toBe(earlier)

    receive(refused(earlier, 'superseded'))

    expect(status()).toEqual({ kind: 'quiet' })
  })

  it('COMPONENTS.PREVIEW-4, COMPONENTS.J-9b: an unavailable draft is shown', async () => {
    const channel = await open()

    channel.unavailable('compositions/slot-under-minimum: n: s needs at least 1 items')

    expect(status()).toEqual({ kind: 'unavailable', reason: 'compositions/slot-under-minimum: n: s needs at least 1 items' })
  })

  it('COMPONENTS.PREVIEW-4: obtaining a draft clears what was shown', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))
    receive(refused(latestId(), 'node-unpublished: Hero'))
    expect(status()).toMatchObject({ kind: 'refused' })

    channel.saved(draftSignedAt(2))

    expect(status()).toEqual({ kind: 'quiet' })
  })

  it('COMPONENTS.PREVIEW-4: an answer before any draft was posted changes nothing', async () => {
    await open()

    receive({ protocol: PROTOCOL, kind: 'refused', reason: 'superseded' })

    expect(onstatus).not.toHaveBeenCalled()
  })

  it('COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: a halted channel says why and answers no ready', async () => {
    const channel = await open()
    channel.saved(draftSignedAt(1))
    frame.postMessage.mockClear()

    channel.halted('preview-grant-expired')
    receive(ready())

    expect(posted()).toEqual([])
    expect(status()).toEqual({ kind: 'unavailable', reason: 'preview-grant-expired' })
  })

  it('COMPONENTS.PREVIEW-3: without a frame no message is read', async () => {
    const { openEditorChannel } = await importModule<{ openEditorChannel: OpenEditorChannel }>('#lib/script/components/composition/preview/channel.js')
    openEditorChannel({ composition: 'home', origin: ORIGIN, host, frame: () => null, newId: () => 'id', onstatus }, draftSignedAt(1))

    receive(ready(), { source: null })
    receive(refused('id', 'superseded'), { source: null })

    expect(onstatus).not.toHaveBeenCalled()
  })

  it('COMPONENTS.PREVIEW-4: an answer to a draft posted before an unavailable one changes nothing', async () => {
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

describe('the editor\'s delegated preview channel', () => {
  const select = (nodeUid: unknown, composition: unknown = 'home'): Parsed => ({ protocol: PROTOCOL, kind: 'select', composition, nodeUid })

  it('COMPONENTS.PREVIEW-3, SDK.PREVIEW-2: every posted draft carries its grant', async () => {
    const channel = await open()

    channel.opened(draftSignedAt(1))
    receive(ready())

    expect(posted().map(message => message.grant)).toEqual([GRANT, GRANT])
  })

  it('COMPONENTS.PREVIEW-3: a select of the current composition from the frame is handed to onselect', async () => {
    await open()

    receive(select('n1'))

    expect(onselect.mock.calls).toEqual([['n1']])
  })

  it('COMPONENTS.PREVIEW-3: a select of another composition, another origin, another source, or without a node uid is ignored', async () => {
    await open()

    receive(select('n1', 'about'))
    receive(select('n1'), { origin: OTHER_ORIGIN })
    receive(select('n1'), { source: { postMessage: vi.fn() } })
    receive(select(''))
    receive(select(7))
    receive({ ...select('n1'), protocol: 'genoacms.preview.v2' })

    expect(onselect).not.toHaveBeenCalled()
  })

  it('COMPONENTS.PREVIEW-3: highlight posts the node uid to the frame origin, and null clears it', async () => {
    const channel = await open()

    channel.highlight('n1')
    channel.highlight(null)

    expect(posted()).toEqual([
      { protocol: PROTOCOL, kind: 'highlight', composition: 'home', nodeUid: 'n1' },
      { protocol: PROTOCOL, kind: 'highlight', composition: 'home', nodeUid: null }
    ])
  })

  it('COMPONENTS.PREVIEW-3, COMPONENTS.PREVIEW-4: a closed channel posts no highlight and ignores select', async () => {
    const channel = await open()
    channel.close()

    channel.highlight('n1')
    receive(select('n1'))

    expect(frame.postMessage).not.toHaveBeenCalled()
    expect(onselect).not.toHaveBeenCalled()
  })
})
