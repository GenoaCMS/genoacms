import { describe, it, expect } from 'vitest'
import {
  readPublication, matchesPin, runnableOn, attributeNames, type ComponentPublication
} from './publication.js'
import * as publications from './publication.js'
import type { JsonValue } from './canonical.js'
import { Verifier, publicationPath } from './client.js'
import * as keys from '../../test/keyManifests.js'

/**
 * Reading a verified payload as a publication.
 *
 * Signature verification is `client.test.ts`'s. What is left here is everything a valid signature
 * does not settle: whether the payload is shaped like a publication, whether it is the one the composition
 * pinned, and whether this runtime can run what it carries.
 *
 * ## What the merge changed about this file
 *
 * There used to be two readers and a third function binding their results together, because a
 * publication was a header and an executable signed separately. The binding could fail with both
 * documents genuine — a description from one release beside code from another — and it was tested on
 * its own precisely because nothing in the happy path exercised it.
 *
 * **That function is gone, and the hazard with it.** What survives is the pair of shape rules it
 * used to express across two documents: a prebuilt component carries no code, a dynamic one carries
 * some. They are asserted below against a single payload, which is the whole point — the CMS can no
 * longer emit either by accident, and a compromised signing key is now the only way to produce one.
 */

const bundle = (over: Record<string, unknown> = {}) => ({
  platform: 'web-esmodule',
  executableCode: 'export default function component () { return 1 }',
  encoding: 'text', platformBound: true, compiledAt: 1_700_000_001_000,
  ceilings: { maxFuel: 1_000_000, maxDepth: 100, maxAllocation: 10_000_000 },
  ...over
})

const publication = (over: Record<string, unknown> = {}): JsonValue => ({
  uid: 'component-1',
  publicationId: 'publication-2',
  publisherId: 'user-1',
  publishedAt: 1_700_000_000_000,
  note: 'released',
  type: 'dynamic',
  name: 'Hero',
  attributes: {},
  attributeOrder: ['attr-1'],
  executables: [bundle()],
  ...over
} as JsonValue)

/** A prebuilt payload: no code, and the key absent rather than empty. */
const prebuilt = (over: Record<string, unknown> = {}): JsonValue => {
  const { executables: _dropped, ...rest } = publication({ type: 'prebuilt', ...over }) as Record<string, unknown>
  return rest as JsonValue
}

const read = (payload: JsonValue): ComponentPublication => {
  const result = readPublication(payload)
  if (!result.ok) throw Error(`expected a readable publication, got ${result.reason}`)
  return result.value
}

describe('reading a publication', () => {
  it('SDK.PUBLICATION-1: reads the description a component is called by', () => {
    expect(read(publication())).toMatchObject({
      uid: 'component-1',
      publicationId: 'publication-2',
      publisherId: 'user-1',
      type: 'dynamic',
      name: 'Hero',
      attributeOrder: ['attr-1']
    })
  })

  it('SDK.PUBLICATION-1: reads the code in the same document', () => {
    // The merge, in one assertion: what a component accepts and what it does arrive together, under
    // one signature, with no second fetch and nothing to check them against each other.
    const value = read(publication())

    expect(value.executables).toHaveLength(1)
    expect(value.executables?.[0].executableCode).toContain('function component')
  })

  it('SDK.PUBLICATION-1: reads a prebuilt component, which publishes a description alone', () => {
    const value = read(prebuilt())

    expect(value.type).toBe('prebuilt')
    expect('executables' in value).toBe(false)
  })

  it('SDK.PUBLICATION-1: reads several targets from one release', () => {
    const value = read(publication({ executables: [bundle(), bundle({ platform: 'android-dex' })] }))

    expect(value.executables?.map(e => e.platform)).toEqual(['web-esmodule', 'android-dex'])
  })

  it('SDK.PUBLICATION-1: accepts a component that takes no attributes', () => {
    expect(readPublication(publication({ attributes: {}, attributeOrder: [] })))
      .toMatchObject({ ok: true })
  })
})

describe('refusing a payload a renderer would have to guess about', () => {
  it.each([
    ['a payload that is not an object', 'a string' as unknown as JsonValue, 'publication-not-an-object'],
    ['no uid', publication({ uid: '' }), 'publication-missing-uid'],
    ['no publication id', publication({ publicationId: '' }), 'publication-missing-publication-id'],
    ['no publisher', publication({ publisherId: '' }), 'publication-missing-publisher-id'],
    ['no timestamp', publication({ publishedAt: 'yesterday' }), 'publication-missing-published-at'],
    ['no note', publication({ note: 7 }), 'publication-missing-note'],
    ['an unknown kind', publication({ type: 'native' }), 'publication-unknown-type'],
    ['no name', publication({ name: '' }), 'publication-missing-name'],
    ['no attributes', publication({ attributes: 'none' }), 'publication-missing-attributes'],
    ['no attribute order', publication({ attributeOrder: 'attr-1' }), 'publication-missing-attribute-order']
  ])('SDK.PUBLICATION-1: refuses %s', (_why, payload, reason) => {
    expect(readPublication(payload)).toEqual({ ok: false, reason })
  })

  it('SDK.PUBLICATION-1: refuses a bundle with no code', () => {
    // Not a bundle with nothing in it: a component that renders nothing while carrying a signature
    // saying it was meant to.
    expect(readPublication(publication({ executables: [bundle({ executableCode: '' })] })))
      .toEqual({ ok: false, reason: 'executable-missing-code' })
  })

  describe('the bounds a bundle was compiled against', () => {
    /*
     * Signed alongside the code, so nothing between the CMS and the browser can raise them. Refused
     * rather than defaulted: inventing a ceiling here would be this SDK deciding a limit the
     * instance never signed.
     */
    const withCeilings = (ceilings: unknown) =>
      readPublication(publication({ executables: [bundle({ ceilings })] }))

    it('SDK.PUBLICATION-1: reads them', () => {
      const read = readPublication(publication({ executables: [bundle()] }))

      expect(read.ok && read.value.executables?.[0].ceilings)
        .toEqual({ maxFuel: 1_000_000, maxDepth: 100, maxAllocation: 10_000_000 })
    })

    it('SDK.PUBLICATION-1: refuses a bundle that carries none', () => {
      expect(readPublication(publication({ executables: [bundle({ ceilings: undefined })] })))
        .toEqual({ ok: false, reason: 'executable-missing-ceilings' })
    })

    it.each([
      ['one of the three missing', { maxFuel: 1_000, maxDepth: 10 }],
      ['a ceiling of zero', { maxFuel: 0, maxDepth: 10, maxAllocation: 10 }],
      ['a negative ceiling', { maxFuel: -1, maxDepth: 10, maxAllocation: 10 }],
      ['a fractional ceiling', { maxFuel: 1.5, maxDepth: 10, maxAllocation: 10 }],
      ['a ceiling written as text', { maxFuel: '1000', maxDepth: 10, maxAllocation: 10 }],
      ['not an object at all', 1_000]
    ])('SDK.PUBLICATION-1: refuses %s', (_why, ceilings) => {
      expect(withCeilings(ceilings)).toEqual({ ok: false, reason: 'executable-missing-ceilings' })
    })

    it('SDK.PUBLICATION-1: accepts ceilings a consumer would find restrictive', () => {
      // Whether the numbers are generous is the instance's decision, not this SDK's. What is checked
      // is that they are readable bounds, not that they are comfortable ones.
      expect(withCeilings({ maxFuel: 1, maxDepth: 1, maxAllocation: 1 }).ok).toBe(true)
    })
  })

  it('SDK.PUBLICATION-1: refuses two bundles claiming the same target', () => {
    // Whichever a consumer picked would be signed, so nothing downstream could report the ambiguity.
    const result = readPublication(publication({ executables: [bundle(), bundle()] }))

    expect(result.ok).toBe(false)
    expect(!result.ok && result.reason).toContain('publication-duplicate-platforms')
  })
})

describe('the two rules the merge brought inside one document', () => {
  /*
   * Both used to be answers about a *pair*, reachable only after two fetches and two verifications.
   * Neither can now arise from a CMS that is working — which is what makes them worth testing here:
   * the only remaining way to produce one is a signing key in the wrong hands, and that is exactly
   * the case a consumer must not render.
   */

  it('SDK.PUBLICATION-1: refuses a prebuilt component that carries code', () => {
    // Either the description was swapped for a prebuilt one or the bundle is code nobody asked for.
    // Choosing which document to believe would be guessing.
    const result = readPublication(publication({ type: 'prebuilt' }))

    expect(result.ok).toBe(false)
    expect(!result.ok && result.reason).toContain('publication-unexpected-executables')
  })

  it('SDK.PUBLICATION-1: refuses a dynamic component that carries none', () => {
    expect(readPublication(prebuilt({ type: 'dynamic' })))
      .toEqual({ ok: false, reason: 'publication-missing-executables' })
  })

  it('SDK.PUBLICATION-1: refuses a dynamic component whose bundle list is empty', () => {
    // `[]` and an absent key are different documents once signed, and neither is a runnable release.
    expect(readPublication(publication({ executables: [] })))
      .toEqual({ ok: false, reason: 'publication-missing-executables' })
  })
})

describe('checking a publication against what the composition pinned', () => {
  const pin = { uid: 'component-1', publicationId: 'publication-2' }

  it('SDK.PUBLICATION-1: accepts the publication the composition pinned', () => {
    expect(matchesPin(read(publication()), pin)).toMatchObject({ ok: true })
  })

  it('SDK.PUBLICATION-1: refuses a genuine release of another publication moved onto this path', () => {
    const result = matchesPin(read(publication()), { ...pin, publicationId: 'publication-9' })

    expect(result.ok).toBe(false)
    expect(!result.ok && result.reason).toContain('publication-wrong-publication')
  })

  it('SDK.PUBLICATION-1: refuses another component entirely', () => {
    const result = matchesPin(read(publication()), { ...pin, uid: 'component-9' })

    expect(result.ok).toBe(false)
    expect(!result.ok && result.reason).toContain('publication-wrong-component')
  })

  it('SDK.PUBLICATION-1: refuses a kind the composition did not claim', () => {
    // Two documents, two signatures, made at different times. Verifying either says nothing about
    // the other, which is why the comparison lives here and not in the reader.
    const result = matchesPin(read(publication()), { ...pin, type: 'prebuilt' })

    expect(result.ok).toBe(false)
    expect(!result.ok && result.reason).toContain('publication-wrong-type')
  })

  it('SDK.PUBLICATION-1: does not invent a kind for a caller resolving without a composition', () => {
    // A tool inspecting storage has no claim to compare against. Demanding one would make it supply
    // the answer it is checking, which is not a check.
    expect(matchesPin(read(prebuilt()), pin)).toMatchObject({ ok: true })
  })
})

describe('choosing the bundle this runtime will run', () => {
  it('SDK.PUBLICATION-1: selects the one built for a supported platform', () => {
    const value = read(publication({ executables: [bundle({ platform: 'android-dex' }), bundle()] }))
    const runnable = runnableOn(value, ['web-esmodule'])

    expect(runnable.ok && runnable.value?.platform).toBe('web-esmodule')
  })

  it('SDK.PUBLICATION-1: does not refuse a release merely because it also serves another runtime', () => {
    // The behavior that changed with the list. A single-artifact publication could only be accepted
    // or rejected; one carrying several targets is a release that serves this consumer *and* others,
    // and refusing it would refuse every multi-platform release ever published.
    const value = read(publication({ executables: [bundle({ platform: 'android-dex' }), bundle()] }))

    expect(runnableOn(value, ['web-esmodule'])).toMatchObject({ ok: true })
  })

  it('SDK.PUBLICATION-1: refuses a release with nothing this runtime can run', () => {
    const value = read(publication({ executables: [bundle({ platform: 'android-dex' })] }))
    const runnable = runnableOn(value, ['web-esmodule'])

    expect(runnable.ok).toBe(false)
    expect(!runnable.ok && runnable.reason).toContain('publication-unsupported-platform')
  })

  it('SDK.PUBLICATION-1: resolves a prebuilt component to no bundle, which is success', () => {
    // Its code is the consuming application's. Absent here is the answer, not a failure to find one.
    const runnable = runnableOn(read(prebuilt()), ['web-esmodule'])

    expect(runnable).toEqual({ ok: true, value: undefined })
  })
})

describe('the names a composition stores its values under', () => {
  /*
   * **What joins a publication to a composition.** A publication states its parameter order as attribute
   * *references* — uids, which exist so renaming an attribute in the CMS does not lose the value
   * bound to it. A published composition keys each node's `data` by the attribute's **name**. So a renderer
   * walks the order, turns each reference into a name here, and looks the value up under it.
   *
   * Getting this wrong is not visible from either document on its own: every signature stays valid
   * while a component is called with the right values in the wrong parameters.
   */

  const described = (attributes: Array<[string, unknown]>): JsonValue => publication({
    attributes: Object.fromEntries(
      attributes.map(([reference, title]) => [reference, { uid: reference, schema: { title } }])
    ),
    attributeOrder: attributes.map(([reference]) => reference)
  }) as JsonValue

  it('SDK.PUBLICATION-2: answers in the order the parameters take them, not the order the attributes are written in', () => {
    const payload = described([['a2', 'Body'], ['a1', 'Heading']])

    expect(attributeNames(read(payload))).toEqual({ ok: true, value: ['Body', 'Heading'] })
  })

  it('SDK.PUBLICATION-2: answers with the name exactly as it was signed', () => {
    // It is a storage key, not a label. Tidying it here would look for a value under something the
    // composition never wrote.
    const payload = described([['a1', ' Heading ']])

    expect(attributeNames(read(payload))).toEqual({ ok: true, value: [' Heading '] })
  })

  it('SDK.PUBLICATION-2: answers nothing for a component that takes no parameters', () => {
    expect(attributeNames(read(described([])))).toEqual({ ok: true, value: [] })
  })

  it('SDK.PUBLICATION-2: refuses two attributes named the same thing', () => {
    // The CMS refuses to save such a component, but publications are immutable and a composition pins one:
    // a release made before that rule existed still verifies and is still reachable. The composition would
    // hold one value where two belong, and one parameter would silently receive the other's.
    const refused = attributeNames(read(described([['a1', 'Heading'], ['a2', 'Heading']])))

    expect(refused.ok).toBe(false)
    expect(!refused.ok && refused.reason).toContain('publication-duplicate-attribute-name')
  })

  it('SDK.PUBLICATION-2: refuses two names that differ only at their ends', () => {
    // Different keys, and the same name to anyone reading them. A wider net than equality, on
    // purpose: nobody should have to tell "Body" from "Body " by eye to know which value is lost.
    const refused = attributeNames(read(described([['a1', 'Body'], ['a2', 'Body ']])))

    expect(refused.ok).toBe(false)
  })

  it('SDK.PUBLICATION-2: keeps two names apart when they differ in case', () => {
    // Two names a person chose to write differently, which survive into two distinct parameters.
    expect(attributeNames(read(described([['a1', 'Body'], ['a2', 'body']]))).ok).toBe(true)
  })

  it('SDK.PUBLICATION-2: refuses an order naming an attribute the publication does not describe', () => {
    // One parameter would have no name and therefore no value, while every later argument stayed in
    // place — a call that looks ordinary and is wrong from that position on.
    const payload = publication({
      attributes: { a1: { uid: 'a1', schema: { title: 'Heading' } } },
      attributeOrder: ['a1', 'a2']
    })

    expect(attributeNames(read(payload)).ok).toBe(false)
  })

  it('SDK.PUBLICATION-2: refuses an attribute with no name to look a value up by', () => {
    const refused = attributeNames(read(described([['a1', undefined]])))

    expect(refused.ok).toBe(false)
    expect(!refused.ok && refused.reason).toContain('publication-attribute-unnamed')
  })

  it('SDK.PUBLICATION-2: refuses an attribute whose schema is not an object', () => {
    const payload = publication({
      attributes: { a1: { uid: 'a1', schema: 'Heading' } },
      attributeOrder: ['a1']
    })

    expect(attributeNames(read(payload)).ok).toBe(false)
  })
})

describe('the props a prebuilt component receives', () => {
  const RESERVED = [
    'key', 'ref', 'is', 'passthrough', 'constructor', 'hasOwnProperty', 'isPrototypeOf',
    'propertyIsEnumerable', 'toLocaleString', 'toString', 'valueOf'
  ]

  const attributeProps = (value: ComponentPublication): unknown =>
    (publications as unknown as { attributeProps: (value: ComponentPublication) => unknown }).attributeProps(value)

  const naming = (
    entries: Array<{ reference: string, name?: string, title: string }>,
    attributeOrder = entries.map(one => one.reference)
  ): ComponentPublication => read(prebuilt({
    attributes: Object.fromEntries(entries.map(({ reference, name, title }) =>
      [reference, { uid: reference, ...(name === undefined ? {} : { name }), schema: { title } }]
    )),
    attributeOrder
  }))

  it('SDK.PUBLICATION-2: attributeProps returns prop names paired with schema.title keys in attributeOrder', () => {
    const value = naming([
      { reference: 'a1', name: 'heading', title: 'Hero heading' },
      { reference: 'a2', name: 'body', title: 'Main body' }
    ])

    expect(attributeProps(value)).toEqual({
      ok: true,
      value: [{ name: 'heading', key: 'Hero heading' }, { name: 'body', key: 'Main body' }]
    })
  })

  it('SDK.PUBLICATION-2: attributeProps refuses missing, invalid, reserved, and duplicate prop names', () => {
    const refused: Array<[string | undefined, string]> = [
      [undefined, 'publication-attribute-missing-prop-name: a1'],
      ['', 'publication-attribute-missing-prop-name: a1'],
      ['550e8400-e29b', 'publication-attribute-invalid-prop-name: a1: "550e8400-e29b"'],
      ['1a', 'publication-attribute-invalid-prop-name: a1: "1a"'],
      ...RESERVED.map(name => [name, `publication-attribute-reserved-prop-name: a1: "${name}"`] as [string, string])
    ]

    expect(RESERVED).toHaveLength(11)
    for (const [name, reason] of refused) {
      expect(attributeProps(naming([{ reference: 'a1', name, title: 'One' }])), reason)
        .toEqual({ ok: false, reason })
    }
    expect(attributeProps(naming([
      { reference: 'a1', name: 'title', title: 'One' },
      { reference: 'a2', name: 'title', title: 'Two' }
    ]))).toEqual({ ok: false, reason: 'publication-duplicate-prop-name: "title"' })
  })

  it('SDK.PUBLICATION-2: attributeProps allows children and multiple slots', () => {
    const value = naming([
      { reference: 'a1', name: 'children', title: 'Children' },
      { reference: 'a2', name: 'start', title: 'Start' },
      { reference: 'a3', name: 'end', title: 'End' }
    ])

    expect(attributeProps(value)).toEqual({
      ok: true,
      value: [{ name: 'children', key: 'Children' }, { name: 'start', key: 'Start' }, { name: 'end', key: 'End' }]
    })
  })

  it('SDK.PUBLICATION-2: attributeProps refuses the first violation in attributeOrder', () => {
    const value = naming(
      [{ reference: 'a', name: '1a', title: 'One' }, { reference: 'b', name: 'key', title: 'Two' }],
      ['b', 'a']
    )

    expect(attributeProps(value)).toEqual({ ok: false, reason: 'publication-attribute-reserved-prop-name: b: "key"' })
  })
})

describe('the encoding and the flag of an executable', () => {
  it('SDK.PUBLICATION-1: a build in base64 that is bound to no platform is read as it is', () => {
    const { encoding: _encoding, platformBound: _platformBound, ...without } = bundle() as Record<string, unknown>
    const read = readPublication(publication({ executables: [{ ...without, encoding: 'base64', platformBound: false }] }))

    expect(read).toMatchObject({ ok: true, value: { executables: [{ encoding: 'base64', platformBound: false }] } })
  })

  it.each([
    { name: 'no encoding', members: { platformBound: true }, reason: 'executable-unknown-encoding' },
    { name: 'an unknown one', members: { encoding: 'hex', platformBound: true }, reason: 'executable-unknown-encoding' },
    { name: 'no platformBound', members: { encoding: 'text' }, reason: 'executable-missing-platform-bound' },
    { name: 'a text for it', members: { encoding: 'text', platformBound: 'true' }, reason: 'executable-missing-platform-bound' }
  ])('SDK.PUBLICATION-1: an executable needs its encoding and its flag: $name', ({ members, reason }) => {
    const { encoding: _encoding, platformBound: _platformBound, ...without } = bundle() as Record<string, unknown>

    expect(readPublication(publication({ executables: [{ ...without, ...members }] }))).toEqual({ ok: false, reason })
  })
})

describe('the order of the platforms a verifier is given', () => {
  const root = keys.rootKeypair(1)
  const current = keys.subordinateKeypair(2)
  const currentId = keys.keyIdOf(current.publicKey)

  const signed = publication({
    executables: [
      bundle({ encoding: 'text', platformBound: true }),
      bundle({ platform: 'wasm', executableCode: 'AA==', encoding: 'base64', platformBound: false })
    ]
  })

  const source = keys.recordingSource({
    [keys.MANIFEST_PATH]: keys.signedManifest(root, {
      sequence: 3, current: currentId, keys: [keys.entryOf(current, { createdAt: 1 })]
    } as JsonValue),
    [keys.keyFilePathOf(currentId)]: keys.keyFileOf(current),
    [publicationPath('component-1', 'publication-2')]:
      keys.signedBySubordinate(current, 'genoacms.componentPublication.v1', signed)
  }).source

  const chosen = async (platforms: string[]): Promise<unknown> => {
    const verifier = new Verifier({ rootPublicKey: root.publicKey, source, platforms })
    const verdict = await verifier.component({ uid: 'component-1', publicationId: 'publication-2', type: 'dynamic' })
    if (verdict === undefined || !verdict.valid) throw new Error(verdict?.reason ?? 'absent')
    return verdict.value.executable?.platform
  }

  it.fails('SDK.PUBLICATION-1: the bundle is chosen in the verifier\'s order', async () => {
    expect(await chosen(['web-esmodule', 'wasm'])).toBe('web-esmodule')
    expect(await chosen(['wasm', 'web-esmodule'])).toBe('wasm')
  }, 60_000)
})
