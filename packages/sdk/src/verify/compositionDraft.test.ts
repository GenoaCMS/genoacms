import { describe, it, expect } from 'vitest'
import { Verifier, compositionTreePath } from './index.js'
import type { JsonValue } from './canonical.js'
import { hoistGenoa } from '../index.js'
import * as keys from '../../test/keyManifests.js'
import {
  DRAFT_DOCUMENT, TREE_DOCUMENT, SIGNED_AT, root, current, currentId, heroTree, signed, draftPayload,
  delegatedDraft, signedGrant, ephemeral, NOW, bucket, GRANT_DOCUMENT, grantPayload
} from '../../test/drafts.js'

/** SDK.PREVIEW-1: the format of a composition draft signed by a delegated key under a grant (SDK.PREVIEW-4), against real signatures. */

const signedDraft = (tree: unknown, over: Record<string, unknown> = {}) => delegatedDraft(tree, over)

const SIGNING_MS = 60_000
const TREE = heroTree('Drafted')
const WRONG_TYPE = 'envelope-wrong-type: expected genoacms.compositionTree.v1, found genoacms.compositionDraft.v1'

const verifierOf = (served: Record<string, unknown> = bucket()) =>
  new Verifier({ rootPublicKey: root.publicKey, source: keys.recordingSource(served).source })

const readDraft = async (candidate: unknown, served?: Record<string, unknown>, ...grant: unknown[]) =>
  await (verifierOf(served) as any).compositionDraft(candidate, grant.length === 0 ? signedGrant() : grant[0], NOW)

const publishedAtHome = (envelope: unknown): Record<string, unknown> =>
  ({ ...bucket(), [compositionTreePath('home')]: envelope })

const malformed = (what: string) => ({ valid: false, reason: `composition-draft-malformed: ${what}` })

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

describe('reading a composition draft', () => {
  it('SDK.PREVIEW-1, SDK.READ-2: a draft carries nodeUid on its nodes, and the grant is required', async () => {
    const tree = { ...heroTree('Drafted'), nodeUid: 'node-1' }

    expect(await readDraft(signedDraft(tree))).toMatchObject({ valid: true, value: { root: { nodeUid: 'node-1' } } })
    expect(await readDraft(signedDraft({ ...heroTree('Drafted'), nodeUid: '' }))).toMatchObject({ valid: false, reason: expect.stringContaining('node-uid-invalid') })
    expect(await readDraft(signedDraft(TREE), undefined, undefined)).toMatchObject({ valid: false })
  }, SIGNING_MS)
})

describe('reading a signed composition draft', () => {
  it('SDK.PREVIEW-1: a signed draft is accepted with its name, time and tree', async () => {
    expect(await readDraft(signedDraft(TREE))).toEqual({
      valid: true,
      value: { draft: true, name: 'home', signedAt: SIGNED_AT, root: TREE }
    })
  }, SIGNING_MS)

  it('SDK.PREVIEW-1: a draft is never read as a published composition', async () => {
    const verifier = verifierOf(publishedAtHome(signedDraft(TREE)))

    expect(await verifier.compositionTree('home')).toEqual({ valid: false, reason: WRONG_TYPE })
  }, SIGNING_MS)

  it('SDK.PREVIEW-1: genoa.composition refuses a draft stored at a composition\'s path', async () => {
    const { source } = keys.recordingSource(publishedAtHome(signedDraft(TREE)))

    const genoa = await hoistGenoa({ rootPublicKey: root.publicKey, storage: source } as never) as any

    expect(await genoa.composition('home')).toEqual({ ok: false, name: 'home', kind: 'refused', reason: WRONG_TYPE })
  }, SIGNING_MS)

  it('SDK.PREVIEW-1: a published tree is not a draft', async () => {
    expect(await readDraft(signed(TREE_DOCUMENT, TREE))).toEqual({
      valid: false,
      reason: 'envelope-wrong-type: expected genoacms.compositionDraft.v1, found genoacms.compositionTree.v1'
    })
  }, SIGNING_MS)

  it('SDK.PREVIEW-1: a changed payload is refused', async () => {
    const envelope = signedDraft(TREE)
    const changed = (over: Record<string, unknown>) =>
      ({ ...envelope, payload: draftPayload(TREE, over) as unknown as JsonValue })
    const refused = { valid: false, reason: 'envelope-signature-invalid' }

    expect(await readDraft(changed({ name: 'about' }))).toEqual(refused)
    expect(await readDraft(changed({ signedAt: SIGNED_AT + 1 }))).toEqual(refused)
    expect(await readDraft(changed({ draft: false }))).toEqual(refused)
  }, SIGNING_MS)

  it('SDK.PREVIEW-1: a draft under a grant of a revoked issuer is refused', async () => {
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

  it('SDK.PREVIEW-1: a malformed payload is refused member by member', async () => {
    const verifier = verifierOf() as any

    for (const [payload, what] of MALFORMED) {
      const verdict = await verifier.compositionDraft(signed(DRAFT_DOCUMENT, payload, ephemeral), signedGrant(), NOW)

      expect(verdict, JSON.stringify(payload)).toEqual(malformed(what))
    }
  }, SIGNING_MS)

  it('SDK.PREVIEW-1: a signedAt beyond the safe integers is malformed', async () => {
    expect(await readDraft(signedDraft(TREE, { signedAt: 2 ** 53 }))).toEqual(malformed('signedAt'))
  }, SIGNING_MS)

  it('SDK.PREVIEW-1: the age of a draft is not judged', async () => {
    for (const signedAt of [0, 4_102_444_800_000]) {
      expect(await readDraft(signedDraft(TREE, { signedAt })))
        .toMatchObject({ valid: true, value: { signedAt } })
    }
  }, SIGNING_MS)
})

describe('a draft of before', () => {
  it('SDK.PREVIEW-1: a draft signed under the type of before is refused', async () => {
    const draft = signed('genoacms.pageDraft.v1', draftPayload(TREE), ephemeral)

    expect(await verifierOf().compositionDraft(draft, signedGrant(), NOW)).toEqual({
      valid: false,
      reason: 'envelope-wrong-type: expected genoacms.compositionDraft.v1, found genoacms.pageDraft.v1'
    })
  }, SIGNING_MS)

  it('SDK.PREVIEW-4: a grant for a page is refused', async () => {
    const members: Record<string, unknown> = grantPayload()
    delete members.composition
    const grant = signed(GRANT_DOCUMENT, { ...members, page: 'home' })
    const draft = signed('genoacms.compositionDraft.v1', draftPayload(TREE), ephemeral)

    expect(await verifierOf().compositionDraft(draft, grant, NOW))
      .toEqual({ valid: false, reason: 'preview-grant-malformed: payload' })
  }, SIGNING_MS)
})
