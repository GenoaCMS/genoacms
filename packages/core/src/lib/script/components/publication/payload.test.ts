import { describe, it, expect } from 'vitest'
import {
  buildComponentPublication,
  describingDigest,
  PublicationPayloadError,
  type PublishedExecutable
} from './payload'
import type { ComponentHeader } from '../componentHeader/component/types'

/**
 * Assembling what a signature will cover.
 *
 * Signing is `payload.server.ts`'s and writing is `io.server.ts`'s. What is decided here is the
 * payload itself, which is worth its own file because **the envelope's digest covers it whole**: a
 * member the builder gets wrong is not a smaller document, it is a signed claim nobody made.
 *
 * ## The cases that came in with the merge
 *
 * A publication used to be two signed documents, and the two combinations below were **cross-document
 * failures** — caught by the consumer, after both halves had been fetched and both signatures
 * verified. In one document they are malformed payloads, refused before anything is signed:
 *
 * - a prebuilt component carrying a bundle, which is code nobody asked for;
 * - a dynamic component carrying none, which verifies and renders nothing.
 *
 * Testing them here rather than in the SDK is the point of the merge. The SDK still refuses both,
 * because a signing key in the wrong hands can produce either — but the CMS can no longer emit one
 * by accident, and that is a property the old shape could not have.
 */

const header = (over: Partial<ComponentHeader> = {}): ComponentHeader => ({
  uid: 'component-1',
  type: 'dynamic',
  name: 'Hero',
  attributes: { 'attr-1': { uid: 'attr-1', name: 'heading', type: 'string' } },
  attributeOrder: ['attr-1'],
  ...over
} as ComponentHeader)

const CEILINGS = { maxFuel: 1_000_000, maxDepth: 100, maxAllocation: 10_000_000 }

const bundle = (over: Partial<PublishedExecutable> = {}): PublishedExecutable => ({
  platform: 'web-esmodule',
  executableCode: 'export default function component () { return 1 }',
  encoding: 'text',
  platformBound: true,
  compiledAt: 1_700_000_001_000,
  ceilings: CEILINGS,
  ...over
})

const subject = {
  publicationId: 'publication-2',
  publisherId: 'user-1',
  publishedAt: 1_700_000_000_000,
  note: 'released'
}

const build = (
  headerOver: Partial<ComponentHeader> = {},
  executables?: PublishedExecutable[]
) => buildComponentPublication(subject, header(headerOver), executables)

describe('building a publication', () => {
  it('COMPONENTS.PUBLICATION-4: carries everything a consumer needs to call the component', () => {
    expect(build({}, [bundle()])).toMatchObject({
      uid: 'component-1',
      publicationId: 'publication-2',
      publisherId: 'user-1',
      publishedAt: 1_700_000_000_000,
      note: 'released',
      type: 'dynamic',
      name: 'Hero',
      attributeOrder: ['attr-1']
    })
  })

  it('COMPONENTS.PUBLICATION-4: carries the bundles as a list', () => {
    // A list rather than one bundle, so a second target is an extra element rather than a second
    // signed format — and so a composition never has to pin a platform.
    const publication = build({}, [bundle()])

    expect(publication.executables).toHaveLength(1)
    expect(publication.executables?.[0]).toMatchObject({ platform: 'web-esmodule' })
  })

  it('COMPONENTS.PUBLICATION-4: accepts several targets in one release', () => {
    const publication = build({}, [bundle(), bundle({ platform: 'android-dex' })])

    expect(publication.executables?.map(e => e.platform)).toEqual(['web-esmodule', 'android-dex'])
  })
})

describe('a prebuilt component', () => {
  it('publishes a description and nothing else', () => {
    const publication = build({ type: 'prebuilt' })

    expect(publication.type).toBe('prebuilt')
    expect(publication.name).toBe('Hero')
  })

  it('COMPONENTS.PUBLICATION-4: omits the key rather than writing an empty list', () => {
    // Under RFC 8785 `{}` and `{"executables":[]}` are different documents. A producer writing one
    // where another wrote the other would sign the same release two ways, and no consumer could tell
    // which was meant.
    expect('executables' in build({ type: 'prebuilt' })).toBe(false)
  })

  it('COMPONENTS.PUBLICATION-4: is refused if it carries code', () => {
    // Its code lives in the consuming application. A bundle here is either a description that was
    // swapped or a bundle nobody asked for, and the CMS should not be able to emit either.
    expect(() => build({ type: 'prebuilt' }, [bundle()]))
      .toThrow(PublicationPayloadError)
  })
})

describe('a dynamic component', () => {
  it('COMPONENTS.PUBLICATION-4: is refused if it carries no code', () => {
    // It would verify and render nothing — kept apart from "this component was never published".
    expect(() => build({})).toThrow(PublicationPayloadError)
  })

  it('COMPONENTS.PUBLICATION-4: is refused if its list of bundles is empty', () => {
    expect(() => build({}, [])).toThrow(PublicationPayloadError)
  })

  it('COMPONENTS.PUBLICATION-4: is refused if two bundles claim the same platform', () => {
    // Not a richer publication: one that does not say which bundle to run. Whichever a consumer
    // picked would be signed, so nothing downstream could report the ambiguity.
    expect(() => build({}, [bundle(), bundle({ executableCode: 'export default () => 2' })]))
      .toThrow(/one bundle per platform/)
  })
})

describe('an executable\'s encoding and flag', () => {
  it.each([
    { name: 'another encoding', members: { encoding: 'hex', platformBound: true } },
    { name: 'none', members: { platformBound: true } },
    { name: 'no flag', members: { encoding: 'text' } },
    { name: 'a text for it', members: { encoding: 'text', platformBound: 'true' } }
  ])('COMPONENTS.PUBLICATION-4: an executable needs a known encoding and a flag: $name', ({ members }) => {
    const { encoding: _encoding, platformBound: _platformBound, ...without } = bundle() as unknown as Record<string, unknown>

    expect(() => build({}, [{ ...without, ...members } as unknown as ReturnType<typeof bundle>])).toThrow(PublicationPayloadError)
  })
})

describe('refusing a payload that would sign a claim nobody made', () => {
  it.each([
    ['a blank publisher', () => buildComponentPublication({ ...subject, publisherId: '  ' }, header(), [bundle()])],
    ['a blank publication id', () => buildComponentPublication({ ...subject, publicationId: '' }, header(), [bundle()])],
    ['a non-numeric timestamp', () => buildComponentPublication({ ...subject, publishedAt: NaN }, header(), [bundle()])],
    ['an empty bundle', () => build({}, [bundle({ executableCode: '   ' })])],
    ['a bundle with no platform', () => build({}, [bundle({ platform: '' })])]
  ])('COMPONENTS.PUBLICATION-4: refuses %s', (_why, attempt) => {
    expect(attempt).toThrow(PublicationPayloadError)
  })

  it('accepts an empty note, which is a choice rather than an omission', () => {
    // Unlike a publisher, a release genuinely may have nothing said about it.
    expect(buildComponentPublication({ ...subject, note: '' }, header(), [bundle()]).note).toBe('')
  })
})

describe('the digest that decides whether to publish again', () => {
  it('COMPONENTS.PUBLICATION-2: ignores which publication carried the description', () => {
    // The publication identifier is different every time by construction, so including it would make
    // every release count as changed and defeat `no change, no publication` entirely.
    expect(describingDigest(header())).toBe(describingDigest(header()))
  })

  it('COMPONENTS.PUBLICATION-2: moves when the attribute order moves', () => {
    // Reordering the attributes reorders the arguments, so this is a change even though every
    // attribute is the same one.
    const reordered = header({
      attributes: {
        'attr-1': { uid: 'attr-1', name: 'heading', type: 'string' },
        'attr-2': { uid: 'attr-2', name: 'body', type: 'string' }
      } as unknown as ComponentHeader['attributes'],
      attributeOrder: ['attr-2', 'attr-1']
    })

    expect(describingDigest(reordered)).not.toBe(describingDigest(header()))
  })

  it('COMPONENTS.PUBLICATION-2: moves when the kind changes', () => {
    expect(describingDigest(header({ type: 'prebuilt' }))).not.toBe(describingDigest(header()))
  })
})

describe('the prop names a publication carries', () => {
  const KINDS = ['prebuilt', 'dynamic'] as const

  const missingTitled = (title: string, uid: string): string =>
    `components/missing-prop-name: attribute "${title}" (${uid}) has no prop name. Set a prop name on every attribute before publishing.`
  const missingUntitled = (uid: string): string =>
    `components/missing-prop-name: attribute ${uid} has no prop name. Set a prop name on every attribute before publishing.`
  const invalid = (name: string): string =>
    `components/invalid-prop-name: "${name}" is not a valid prop name. A prop name must start with an ASCII letter and contain only ASCII letters, digits, or underscores.`
  const reserved = (name: string): string =>
    `components/reserved-prop-name: "${name}" is a reserved prop name. Choose another prop name.`
  const duplicate = (name: string): string =>
    `components/duplicate-prop-name: "${name}" is used by more than one attribute. Each attribute must have a unique prop name.`

  const naming = (entries: Array<{ uid: string, name: string, title: string }>): Partial<ComponentHeader> => ({
    attributes: Object.fromEntries(entries.map(({ uid, name, title }) =>
      [uid, { uid, name, type: 'string', schema: { type: 'string', title, description: '', required: false } }]
    )) as unknown as ComponentHeader['attributes'],
    attributeOrder: entries.map(one => one.uid)
  })

  const buildOfKind = (type: 'prebuilt' | 'dynamic', over: Partial<ComponentHeader>) =>
    build({ type, ...over }, type === 'dynamic' ? [bundle()] : undefined)

  const refusal = (run: () => unknown): unknown => {
    try {
      run()
    } catch (error) {
      return error
    }
    return undefined
  }

  const expectRefusal = (type: 'prebuilt' | 'dynamic', over: Partial<ComponentHeader>, message: string): void => {
    const error = refusal(() => buildOfKind(type, over))
    expect(error, `${type}: ${message}`).toBeInstanceOf(PublicationPayloadError)
    expect((error as Error).message, type).toBe(message)
  }

  it('COMPONENTS.PUBLICATION-4, COMPONENTS.CATALOG-15: building a publication of either kind refuses empty, invalid, reserved, or duplicate prop names', () => {
    for (const type of KINDS) {
      expectRefusal(type, naming([{ uid: 'a', name: '', title: 'Hero heading' }]), missingTitled('Hero heading', 'a'))
      expectRefusal(type, naming([{ uid: 'a', name: 'attr-1', title: 'One' }]), invalid('attr-1'))
      expectRefusal(type, naming([{ uid: 'a', name: 'ref', title: 'One' }]), reserved('ref'))
      expectRefusal(type, naming([{ uid: 'a', name: 'title', title: 'One' }, { uid: 'b', name: 'title', title: 'Two' }]), duplicate('title'))
    }
  })

  it('COMPONENTS.PUBLICATION-4, COMPONENTS.CATALOG-15: an empty prop name is refused with the titled or the untitled message', () => {
    for (const type of KINDS) {
      expectRefusal(type, naming([{ uid: 'a', name: '', title: 'Hero heading' }]), missingTitled('Hero heading', 'a'))
      expectRefusal(type, naming([{ uid: 'a', name: '', title: '' }]), missingUntitled('a'))
    }
  })

  it('COMPONENTS.PUBLICATION-4: publishing refuses the first violation in attributeOrder', () => {
    const over = {
      ...naming([{ uid: 'a', name: '', title: 'One' }, { uid: 'b', name: 'key', title: 'Two' }]),
      attributeOrder: ['b', 'a']
    }

    for (const type of KINDS) expectRefusal(type, over, reserved('key'))
  })

  it('COMPONENTS.PUBLICATION-2: changing an attribute\'s prop name changes describingDigest', () => {
    const before = header(naming([{ uid: 'a', name: '550e8400-e29b-41d4-a716-446655440000', title: 'Heading' }]))
    const after = header(naming([{ uid: 'a', name: 'heading', title: 'Heading' }]))

    expect(describingDigest(after)).not.toBe(describingDigest(before))
  })
})
