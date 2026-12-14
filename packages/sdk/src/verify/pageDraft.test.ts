import { describe, it, expect } from 'vitest'
import { Verifier, pageTreePath } from './index.js'
import type { JsonValue } from './canonical.js'
import { hoistGenoa } from '../index.js'
import * as keys from '../../test/keyManifests.js'
import {
  DRAFT_DOCUMENT, TREE_DOCUMENT, SIGNED_AT, root, current, currentId, heroTree, signed, draftPayload,
  signedDraft, bucket
} from '../../test/drafts.js'

/** PRV-1: the format of a signed page draft, against real signatures. */

const SIGNING_MS = 60_000
const TREE = heroTree('Drafted')
const WRONG_TYPE = 'envelope-wrong-type: expected genoacms.pageTree.v1, found genoacms.pageDraft.v1'

const verifierOf = (served: Record<string, unknown> = bucket()) =>
  new Verifier({ rootPublicKey: root.publicKey, source: keys.recordingSource(served).source })

const readDraft = async (candidate: unknown, served?: Record<string, unknown>) =>
  await (verifierOf(served) as any).pageDraft(candidate)

const publishedAtHome = (envelope: unknown): Record<string, unknown> =>
  ({ ...bucket(), [pageTreePath('home')]: envelope })

const malformed = (what: string) => ({ valid: false, reason: `page-draft-malformed: ${what}` })

const without = (member: string): Record<string, unknown> => {
  const payload: Record<string, unknown> = draftPayload(TREE)
  delete payload[member]
  return payload
}

/** Each payload breaks the rows named, and the first of them is the answer. */
const MALFORMED: ReadonlyArray<[unknown, string]> = [
  ['a draft', 'payload'],
  [[draftPayload(TREE)], 'payload'],
  [null, 'payload'],
  [without('draft'), 'payload'],
  [without('name'), 'payload'],
  [without('signedAt'), 'payload'],
  [without('root'), 'payload'],
  [draftPayload(TREE, { expiresAt: SIGNED_AT }), 'payload'],
  [draftPayload(TREE, { expiresAt: SIGNED_AT, draft: false }), 'payload'],
  [draftPayload(TREE, { draft: false }), 'draft'],
  [draftPayload(TREE, { draft: 'true' }), 'draft'],
  [draftPayload(TREE, { draft: 1 }), 'draft'],
  [draftPayload(TREE, { draft: false, name: '' }), 'draft'],
  [draftPayload(TREE, { name: '' }), 'name'],
  [draftPayload(TREE, { name: 5 }), 'name'],
  [draftPayload(TREE, { name: '', signedAt: -1 }), 'name'],
  [draftPayload(TREE, { signedAt: -1 }), 'signedAt'],
  [draftPayload(TREE, { signedAt: 1.5 }), 'signedAt'],
  [draftPayload(TREE, { signedAt: '0' }), 'signedAt'],
  [draftPayload(TREE, { signedAt: null }), 'signedAt'],
  [draftPayload(TREE, { signedAt: -1, root: {} }), 'signedAt'],
  [draftPayload('a tree'), 'root: node-not-an-object'],
  [draftPayload({ component: '' }), 'root: node-missing-component'],
  [draftPayload(heroTree({} as never)), "root: node-attribute-not-a-value (at 'Title')"]
]

describe('reading a signed page draft', () => {
  it.fails('PRV-1: a signed draft is accepted with its name, time and tree', async () => {
    expect(await readDraft(signedDraft(TREE))).toEqual({
      valid: true,
      value: { draft: true, name: 'home', signedAt: SIGNED_AT, root: TREE }
    })
  }, SIGNING_MS)

  it('PRV-1: a draft is never read as a published page', async () => {
    const verifier = verifierOf(publishedAtHome(signedDraft(TREE)))

    expect(await verifier.pageTree('home')).toEqual({ valid: false, reason: WRONG_TYPE })
  }, SIGNING_MS)

  it.fails('PRV-1: genoa.page refuses a draft stored at a page\'s path', async () => {
    const { source } = keys.recordingSource(publishedAtHome(signedDraft(TREE)))

    const genoa = await hoistGenoa({ rootPublicKey: root.publicKey, storage: source } as never) as any

    expect(await genoa.page('home')).toEqual({ ok: false, name: 'home', kind: 'refused', reason: WRONG_TYPE })
  }, SIGNING_MS)

  it.fails('PRV-1: a published tree is not a draft', async () => {
    expect(await readDraft(signed(TREE_DOCUMENT, TREE))).toEqual({
      valid: false,
      reason: 'envelope-wrong-type: expected genoacms.pageDraft.v1, found genoacms.pageTree.v1'
    })
  }, SIGNING_MS)

  it.fails('PRV-1: a changed payload is refused', async () => {
    const envelope = signedDraft(TREE)
    const changed = (over: Record<string, unknown>) =>
      ({ ...envelope, payload: draftPayload(TREE, over) as unknown as JsonValue })
    const refused = { valid: false, reason: 'envelope-signature-invalid' }

    expect(await readDraft(changed({ name: 'about' }))).toEqual(refused)
    expect(await readDraft(changed({ signedAt: SIGNED_AT + 1 }))).toEqual(refused)
    expect(await readDraft(changed({ draft: false }))).toEqual(refused)
  }, SIGNING_MS)

  it.fails('PRV-1: a draft of a revoked key is refused', async () => {
    const next = keys.subordinateKeypair(3)
    const revoked = {
      ...bucket(),
      [keys.MANIFEST_PATH]: keys.signedManifest(root, {
        sequence: 4,
        current: keys.keyIdOf(next.publicKey),
        keys: [keys.entryOf(current, { createdAt: 1, revokedAt: 2 }), keys.entryOf(next, { createdAt: 3 })]
      } as JsonValue)
    }

    expect(await readDraft(signedDraft(TREE), revoked))
      .toEqual({ valid: false, reason: `key-unresolvable: ${currentId} is unknown or revoked` })
  }, SIGNING_MS)

  it.fails('PRV-1: a malformed payload is refused member by member', async () => {
    const verifier = verifierOf() as any

    for (const [payload, what] of MALFORMED) {
      const verdict = await verifier.pageDraft(signed(DRAFT_DOCUMENT, payload))

      expect(verdict, JSON.stringify(payload)).toEqual(malformed(what))
    }
  }, SIGNING_MS)

  it.fails('PRV-1: a signedAt beyond the safe integers is malformed', async () => {
    expect(await readDraft(signedDraft(TREE, { signedAt: 2 ** 53 }))).toEqual(malformed('signedAt'))
  }, SIGNING_MS)

  it.fails('PRV-1: the age of a draft is not judged', async () => {
    for (const signedAt of [0, 4_102_444_800_000]) {
      expect(await readDraft(signedDraft(TREE, { signedAt })))
        .toMatchObject({ valid: true, value: { signedAt } })
    }
  }, SIGNING_MS)
})
