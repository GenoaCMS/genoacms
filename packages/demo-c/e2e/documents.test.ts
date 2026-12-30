import { afterAll, describe, expect, it } from 'vitest'
import { digest } from '../../sdk/src/verify/canonical'
import { damaged, randomOf, valueOf } from './damage'
import { gameScene, type Skins } from './game'
import { digestsOf, directoryOf, pacman, removeDirectories, type Outcome } from './program'
import {
  MISMADE, MISPLACED, RULE_BREAKING, TREE_PATH, UNRESOLVABLE, UNVERIFIABLE, codedRefusal, exactRefusal, forgedHatWithoutParameter,
  type Refusal, type Tampering
} from './refusals'
import { documentsOf, nodeOf, pathOf, payloadOf, type Component, type Json } from './scene'
import { sdkVerdict } from './sdk'
import { serve, serving, PREFIX } from './server'
import { MANIFEST_PATH, ROOT_KEY, manifestText, signed, type Documents } from './signed'
import { demoSkins } from './skins'

const PUBLISHED = new RegExp(`^${PREFIX}\\.genoacms/(keys/public\\.json|keys/public/[0-9a-f]{16}\\.json|compositions/readables/[A-Za-z0-9][A-Za-z0-9._-]*|components/public/[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*\\.json)$`)

afterAll(removeDirectories)

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex')

const argsFor = (from: string, rootKey = ROOT_KEY): string[] => ['--from', from, '--root-key', rootKey, '--frame', '0']

const run = async (documents: Record<string, string | Buffer>, rootKey?: string): Promise<Outcome> =>
  await pacman(argsFor(await directoryOf(documents), rootKey))

const expectNoPicture = (outcome: Outcome, status: number): void => {
  expect(outcome.status, outcome.stderr).toBe(status)
  expect(outcome.stdout.length).toBe(0)
}

async function refusalFor (tampering: Tampering): Promise<{ refusal: Refusal, outcome: Outcome }> {
  const refusal = tampering.of(await demoSkins())
  const verdict = await sdkVerdict(refusal.documents, { rootKey: refusal.rootKey })
  expect(verdict.startsWith(refusal.reason), verdict).toBe(true)
  const outcome = await run(refusal.documents, refusal.rootKey)
  expectNoPicture(outcome, 1)
  return { refusal, outcome }
}

const documentsNaming = (skins: Skins, name: string): Documents => {
  const safe: Component = { name: 'hostile', type: 'prebuilt', attributes: [] }
  const scene = gameScene(skins, { ghosts: [{ ...nodeOf(safe), component: name }] })
  return documentsOf({ ...scene, publications: [...scene.publications, { path: pathOf('hostile'), payload: { ...payloadOf(safe), name } }] })
}

const escapingNodeScene = (skins: Skins): { documents: Documents, decoy: Documents } => {
  const scene = gameScene(skins)
  const ghost = (scene.tree.data as Json).ghosts as Json[]
  ghost[2].uid = '../../secrets'
  const published = payloadOf({ name: 'pacmanGhost', type: 'dynamic', attributes: [['color', 'string'], ['wears', 'components']], module: skins.ghost })
  const decoy = signed('genoacms.componentPublication.v1', { ...published, uid: '../../secrets' })
  return { documents: documentsOf(scene), decoy: { '.genoacms/secrets/pacmanGhost-1.json': decoy } }
}

async function outcomesOfLeaving (documents: Documents, composition: string[]): Promise<{ outcomes: Outcome[], requested: string[] }> {
  const directory = await directoryOf(documents)
  const server = await serve(serving(documents))
  try {
    const outcomes = [
      await pacman([...argsFor(directory), ...composition]),
      await pacman([...argsFor(server.address), ...composition])
    ]
    return { outcomes, requested: server.requested }
  } finally {
    await server.close()
  }
}

const nested = (levels: number): string => `${'['.repeat(levels)}${']'.repeat(levels)}`

const NO_DOCUMENTS: ReadonlyArray<{ name: string, text: string | Buffer, control: string }> = [
  { name: 'a member twice', text: '{"a":1,"a":2}', control: '{"a":1,"b":2}' },
  { name: 'a member twice, once with an escape', text: '{"a":1,"\\u0061":2}', control: '{"a":1,"\\u0001":2}' },
  { name: 'half a surrogate pair', text: '{"a":"\\ud800"}', control: '{"a":"\u{10000}"}' },
  { name: 'two values', text: '{} {}', control: ' {} ' },
  { name: 'broken UTF-8', text: Buffer.from([0x22, 0xc3, 0x28, 0x22]), control: '"é"' },
  { name: 'a number too large', text: '1e400', control: '1e+300' },
  { name: '513 levels', text: nested(513), control: nested(512) }
]

const inBatches = async <T>(items: T[], size: number, act: (item: T) => Promise<void>): Promise<void> => {
  for (let at = 0; at < items.length; at += size) await Promise.all(items.slice(at, at + size).map(act))
}

const expectSurvived = (outcome: Outcome): void => {
  expect(outcome.signal).toBeNull()
  expect([0, 1], outcome.stderr).toContain(outcome.status)
  expect(outcome.stderr).not.toMatch(/runtime error:|Sanitizer/)
}

describe('the documents of the game', () => {
  it.each(UNVERIFIABLE)('WASM.CONSUMER-1: a document that does not verify stops everything: $name', async (tampering) => {
    const { refusal, outcome } = await refusalFor(tampering)

    expect(outcome.stderr).toMatch(exactRefusal(refusal.path, refusal.reason))
  })

  it.each(MISMADE)('WASM.CONSUMER-1: a document signed or written in another way: $name', async (tampering) => {
    const { refusal, outcome } = await refusalFor(tampering)

    expect(outcome.stderr).toMatch(codedRefusal(refusal.path, refusal.reason.split(':')[0]))
  })

  it('WASM.CONSUMER-1: a publication verifies even when no parameter shows its node', async () => {
    const outcome = await run(forgedHatWithoutParameter(await demoSkins()))

    expectNoPicture(outcome, 1)
    expect(outcome.stderr).toMatch(exactRefusal(pathOf('pacmanHat'), 'envelope-signature-invalid'))
  })

  it.each(MISPLACED)('WASM.CONSUMER-1: a genuine document in another\'s place: $name', async (tampering) => {
    const { refusal, outcome } = await refusalFor(tampering)

    expect(outcome.stderr).toMatch(exactRefusal(refusal.path, refusal.reason))
  })

  it.each(RULE_BREAKING)('WASM.CONSUMER-1: a signed document that breaks a rule: $name', async (tampering) => {
    const { refusal, outcome } = await refusalFor(tampering)

    expect(outcome.stderr).toMatch(codedRefusal(refusal.path, refusal.reason))
  })

  it('WASM.CONSUMER-1: a node without a publication or a value', async () => {
    for (const tampering of UNRESOLVABLE) {
      const { refusal, outcome } = await refusalFor(tampering)

      expect(outcome.stderr).toMatch(codedRefusal(TREE_PATH, refusal.reason))
    }
  })

  it('WASM.CONSUMER-1, DEMOS.ARTIFACT-1: a path is never left', async () => {
    const skins = await demoSkins()
    const { documents, decoy } = escapingNodeScene(skins)
    const escapingNode = await outcomesOfLeaving({ ...documents, ...decoy }, [])

    for (const outcome of escapingNode.outcomes) {
      expectNoPicture(outcome, 1)
      expect(outcome.stderr).toMatch(/^refused: [^\n]+\n$/)
    }

    const game = documentsOf(gameScene(skins))
    const outside = { ...game, '.genoacms/compositions/outside': game[TREE_PATH] }
    const escapingName = await outcomesOfLeaving(outside, ['--composition', '../outside'])

    for (const outcome of escapingName.outcomes) {
      expect(outcome.status, outcome.stderr).toBe(2)
      expect(outcome.stdout.length).toBe(0)
      expect(outcome.stderr).toMatch(/^usage: [^\n]+\n$/)
    }
    for (const path of [...escapingNode.requested, ...escapingName.requested]) expect(path).toMatch(PUBLISHED)
  })

  it('WASM.CONSUMER-3: an older manifest than the mark', async () => {
    const documents = { ...documentsOf(gameScene(await demoSkins())), [MANIFEST_PATH]: manifestText(4) }
    const reason = 'registry-rollback: sequence 4 is below 5'
    expect(await sdkVerdict(documents, { minimumRegistrySequence: 5 })).toBe(reason)
    const directory = await directoryOf(documents)

    const outcome = await pacman([...argsFor(directory), '--minimum-sequence', '5'])

    expectNoPicture(outcome, 1)
    expect(outcome.stderr).toMatch(exactRefusal(MANIFEST_PATH, reason))
  })

  it('WASM.CONSUMER-1: the canonical form agrees with the SDK\'s', async () => {
    const random = randomOf(1)
    const values = Array.from({ length: 1000 }, () => valueOf(random))

    const { outcome, lines } = await digestsOf(values.map(value => JSON.stringify(value)))

    expectSurvived(outcome)
    expect(lines).toEqual(values.map(value => hex(digest(value))))
  })

  it.each(NO_DOCUMENTS)('WASM.CONSUMER-1: a text that is no document is refused: $name', async ({ text, control }) => {
    const { outcome, lines } = await digestsOf([text, control])

    expectSurvived(outcome)
    expect(lines).toEqual(['refused', hex(digest(JSON.parse(control)))])
  })

  it('WASM.CONSUMER-1: a damaged document never breaks the program', async () => {
    const documents = documentsOf(gameScene(await demoSkins()))
    const paths = [TREE_PATH, pathOf('pacmanHat')]
    const random = randomOf(2)
    const changes = Array.from({ length: 2000 }, (_, index) => {
      const path = paths[index % paths.length]
      return { path, text: damaged(random, Buffer.from(documents[path])) }
    })
    const brackets = { path: TREE_PATH, text: Buffer.from('['.repeat(100_000)) }

    const { outcome, lines } = await digestsOf([...changes, brackets].map(change => change.text))

    expectSurvived(outcome)
    expect(lines).toHaveLength(changes.length + 1)
    for (const line of lines) expect(line).toMatch(/^([0-9a-f]{64}|refused)$/)
    await inBatches([...changes.slice(0, 99), brackets], 8, async ({ path, text }) => {
      expectSurvived(await run({ ...documents, [path]: text }))
    })
  })

  it('WASM.CONSUMER-3: a name cannot steer the terminal', async () => {
    const skins = await demoSkins()

    const outcome = await run(documentsNaming(skins, '\u001b[2J\u001b]0;owned\u0007\r\n\u007f\u009b2J\u0085evil'))

    expectNoPicture(outcome, 1)
    const line = Buffer.from(outcome.stderr, 'latin1')
    expect(line.subarray(0, 9).toString()).toBe('refused: ')
    expect(line.at(-1)).toBe(0x0a)
    expect([...line.subarray(0, -1)].filter(byte => byte < 32 || byte === 127)).toEqual([])
    expect(line.toString('utf8')).not.toMatch(/[\u0080-\u009f\ufffd]/)
    expect(outcome.stderr).toContain('evil')
  })
})
