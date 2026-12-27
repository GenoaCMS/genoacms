import { afterAll, describe, expect, it } from 'vitest'
import { castOf, crownedGhost, gameScene, hattedGhost, type Parts, type Skins } from './game'
import { pacman, directoryOf, removeDirectories, pictureOf, type Outcome, type Picture } from './program'
import { moduleOf } from './modules'
import { INABILITIES } from './refusals'
import { COLORS, documentsOf, nodeOf, pathOf, type Component } from './scene'
import { sdkVerdict } from './sdk'
import { answerWith, serve, serving, PREFIX, type Answer } from './server'
import { KEY_FILE_PATH, MANIFEST_PATH, ROOT_KEY, toBase64, type Documents } from './signed'
import { compileSkin, demoSkins } from './skins'

const USAGE = 'usage: pacman --from <directory or URL> --root-key <base64> [--composition <name>] [--minimum-sequence <n>] [--frame <n>]\n'
const FUEL = 'guard-exhausted: fuel (limit 1000000)'
const TREE_PATH = '.genoacms/compositions/readables/pacman'
const DOCUMENT_PATHS = [
  MANIFEST_PATH, KEY_FILE_PATH, TREE_PATH,
  ...['pacmanGame', 'pacmanPlayer', 'pacmanGhost', 'pacmanHat', 'pacmanCrown'].map(pathOf)
]

const ENDLESS = `
let turns: u32 = 0
while (turns < 1 || turns >= 1) turns++
return new Uint8Array(0)
`

const headed = (width: number, height: number, pixelBytes: number): string => `
const picture = new Uint8Array(${8 + pixelBytes})
picture.fill(0xff)
const view = new DataView(picture.buffer)
view.setUint32(0, ${width}, true)
view.setUint32(4, ${height}, true)
return picture
`

const FRAME_AND_DIRECTION = `
const given = new DataView(passthrough.buffer, passthrough.byteOffset, passthrough.byteLength)
const frame = given.getUint32(0, true)
const direction = given.getUint32(4, true)
const picture = new Uint8Array(8 + 8 * 8 * 4)
const view = new DataView(picture.buffer)
view.setUint32(0, 8, true)
view.setUint32(4, 8, true)
for (let i = 8; i < picture.length; i += 4) {
  picture[i] = frame as u8
  picture[i + 1] = (0x11 * (direction + 1)) as u8
  picture[i + 2] = 0xa7
  picture[i + 3] = 0xff
}
return picture
`

// WASM.MODULE-1
const GROWING = `
const filler = new Uint8Array(4 * 1024 * 1024)
const picture = new Uint8Array(8 + 8 * 8 * 4)
const view = new DataView(picture.buffer)
view.setUint32(0, 8, true)
view.setUint32(4, 8, true)
const last = text.charCodeAt(text.length - 1)
for (let i = 8; i < picture.length; i += 4) {
  picture[i] = last as u8
  picture[i + 1] = (text.length / 1000) as u8
  picture[i + 2] = filler[0]
  picture[i + 3] = 0xff
}
return picture
`

const DEEP = `
function down (level: i32): i32 {
  return level < 0 ? 0 : down(level + 1) + 1
}
return new Uint8Array(down(1))
`

const VALUES: Component['attributes'] = [
  ['off', 'boolean'], ['on', 'boolean'], ['names', 'storageResource'], ['related', 'documentReference'], ['size', 'number'], ['none', 'components']
]

const SHOWING_VALUES = `
const picture = new Uint8Array(8 + 8 * 8 * 4)
const view = new DataView(picture.buffer)
view.setUint32(0, 8, true)
view.setUint32(4, 8, true)
const right = !off && on && names.length == 2 && names[0] == 'https://a.example/ž' && names[1] == '' &&
  related.length == 2 && related[0].collection == 'posts' && related[0].id == 'first' && related[1].id == 'second' &&
  size == -1.5 && none.length == 0
for (let i = 8; i < picture.length; i += 4) view.setUint32(i, right ? 0x01a7b2ff : 0xff0000ff)
return picture
`

const skinNamed = (name: string, module: Uint8Array): Component => ({ name, type: 'dynamic', attributes: [], module })

const withGhost = (skins: Skins, skin: Component): Parts => {
  const cast = castOf(skins)
  return { ghosts: [hattedGhost(cast, COLORS), crownedGhost(cast, COLORS), nodeOf(skin)], extra: [skin] }
}

const argsFor = (from: string, ...rest: string[]): string[] => ['--from', from, '--root-key', ROOT_KEY, ...rest]

const run = async (documents: Documents, ...rest: string[]): Promise<Outcome> =>
  await pacman(argsFor(await directoryOf(documents), ...rest))

const drawn = async (documents: Documents, frame = 0): Promise<{ picture: Picture, stderr: string }> => {
  const outcome = await run(documents, '--frame', String(frame))
  expect(outcome.stderr).not.toMatch(/runtime error:|Sanitizer/)
  expect(outcome.status, outcome.stderr).toBe(0)
  return { picture: pictureOf(outcome.stdout), stderr: outcome.stderr }
}

const demoDocuments = async (parts: Parts = {}): Promise<Documents> => documentsOf(gameScene(await demoSkins(), parts))

const windowStarts = (width: number, height: number): number[] =>
  Array.from({ length: (width - 7) * (height - 7) }, (_, index) => Math.floor(index / (width - 7)) * width + index % (width - 7))

const windowAt = (start: number, width: number): number[] =>
  Array.from({ length: 64 }, (_, index) => start + Math.floor(index / 8) * width + index % 8)

// WASM.CONSUMER-2
function expectPlainSquare (good: Picture, bad: Picture): void {
  const { width, height } = good
  const differing = bad.pixels.flatMap((pixel, index) => pixel === good.pixels[index] ? [] : [index])
  const columns = differing.map(index => index % width)
  const rows = differing.map(index => Math.floor(index / width))
  expect(differing.length).toBeGreaterThan(0)
  expect(Math.max(...columns) - Math.min(...columns)).toBeLessThan(16)
  expect(Math.max(...rows) - Math.min(...rows)).toBeLessThan(16)
  const plain = windowStarts(width, height).some(start => {
    const window = windowAt(start, width)
    return window.every(index => bad.pixels[index] === bad.pixels[start]) &&
      window.filter(index => bad.pixels[index] !== good.pixels[index]).length > 32
  })
  expect(plain, 'a plain square of 8 by 8').toBe(true)
}

const colorsOfFrame = (picture: Picture, frame: number): string[] => {
  const red = frame.toString(16).padStart(2, '0')
  return picture.pixels.filter(pixel => new RegExp(`^#${red}(11|22|33|44)a7$`).test(pixel))
}

const SPARSE_MIB = 17 * 1024 * 1024

const tooLong = (declared: boolean): Answer => (_path, response) => {
  const body = Buffer.alloc(SPARSE_MIB, ' ')
  response.writeHead(200, declared ? { 'content-length': String(body.length) } : {})
  response.write(body.subarray(0, 1024))
  response.end(body.subarray(1024))
}

const redirecting: Answer = (path, response) => {
  answerWith(302, '', { location: path.replace(PREFIX, '/moved/') })(path, response)
}

const ADDRESS_FAILURES: ReadonlyArray<{ name: string, answer?: Answer, status: number, line: RegExp }> = [
  { name: '404', answer: answerWith(404), status: 1, line: /^absent: \.genoacms\/keys\/public\.json\n$/ },
  { name: '500', answer: answerWith(500), status: 3, line: /^unreachable: \.genoacms\/keys\/public\.json: [^\n]+\n$/ },
  { name: 'a redirect', answer: redirecting, status: 3, line: /^unreachable: \.genoacms\/keys\/public\.json: [^\n]+\n$/ },
  { name: 'no server', status: 3, line: /^unreachable: \.genoacms\/keys\/public\.json: [^\n]+\n$/ },
  { name: '17 MiB with a length', answer: tooLong(true), status: 3, line: /^unreachable: \.genoacms\/keys\/public\.json: [^\n]+\n$/ },
  { name: '17 MiB without a length', answer: tooLong(false), status: 3, line: /^unreachable: \.genoacms\/keys\/public\.json: [^\n]+\n$/ }
]

const OPTION_FAULTS: ReadonlyArray<{ name: string, args: (from: string) => string[] }> = [
  { name: 'none', args: () => [] },
  { name: 'one unknown', args: from => argsFor(from, '--frame', '0', '--loud') },
  { name: 'a key that is not base64', args: from => ['--from', from, '--root-key', 'not base64!', '--frame', '0'] },
  { name: 'one of 31 bytes', args: from => ['--from', from, '--root-key', toBase64(new Uint8Array(31)), '--frame', '0'] },
  { name: 'a composition ../outside', args: from => argsFor(from, '--frame', '0', '--composition', '../outside') },
  { name: 'a frame that is no number', args: from => argsFor(from, '--frame', 'x') }
]

afterAll(removeDirectories)

describe('the game', () => {
  it('WASM.J-2a, WASM.CONSUMER-1, WASM.CONSUMER-2: the figures wear their skins', async () => {
    const documents = await demoDocuments()
    expect(await sdkVerdict(documents)).toBe('accepted')

    const { picture, stderr } = await drawn(documents)

    expect([picture.width, picture.height]).toEqual([152, 88])
    expect(stderr).toBe('')
    const { changed: _unused, ...worn } = COLORS
    for (const [figure, color] of Object.entries(worn)) expect(picture.pixels, figure).toContain(color)
  })

  it('WASM.CONSUMER-2: a changed colour changes the picture', async () => {
    const before = (await drawn(await demoDocuments())).picture
    const after = (await drawn(await demoDocuments({ colors: { bare: COLORS.changed } }))).picture

    expect(before.pixels).toContain(COLORS.bare)
    expect(after.pixels).not.toContain(COLORS.bare)
    expect(after.pixels).toEqual(before.pixels.map(pixel => pixel === COLORS.bare ? COLORS.changed : pixel))
  })

  it('WASM.CONSUMER-2: a skin gets the frame and the direction', async () => {
    const skin = skinNamed('frameSkin', await compileSkin(FRAME_AND_DIRECTION))
    const documents = await demoDocuments({ player: nodeOf(skin), extra: [skin] })

    const first = (await drawn(documents, 0)).picture
    const later = (await drawn(documents, 5)).picture

    expect(colorsOfFrame(first, 0).length).toBeGreaterThan(0)
    expect(colorsOfFrame(later, 5).length).toBeGreaterThan(0)
  })

  it('WASM.J-2b, WASM.CONSUMER-2, WASM.CONSUMER-3: a skin that never ends', async () => {
    const skins = await demoSkins()
    const endless = skinNamed('endlessSkin', await compileSkin(ENDLESS))
    const good = (await drawn(await demoDocuments(), 3)).picture

    const { picture, stderr } = await drawn(await demoDocuments(withGhost(skins, endless)), 3)

    expect(stderr).toBe(`skipped: endlessSkin: ${FUEL}\n`)
    expect(picture.pixels).not.toContain(COLORS.bare)
    for (const color of [COLORS.player, COLORS.hatted, COLORS.crowned, COLORS.hat, COLORS.crown]) expect(picture.pixels).toContain(color)
    expectPlainSquare(good, picture)
  })

  it.each([
    { name: 'too few bytes', body: headed(2, 2, 15) },
    { name: 'one too many', body: headed(2, 2, 17) },
    { name: 'a width of 0', body: headed(0, 2, 0) },
    { name: 'a width of 17', body: headed(17, 1, 68) }
  ])('WASM.CONSUMER-2: what is no picture is a plain square: $name', async ({ body }) => {
    const skins = await demoSkins()
    const skin = skinNamed('badSkin', await compileSkin(body))
    const good = (await drawn(await demoDocuments())).picture

    const { picture, stderr } = await drawn(await demoDocuments(withGhost(skins, skin)))

    expect(stderr).toBe('skipped: badSkin: not-a-picture\n')
    expectPlainSquare(good, picture)
  })

  it.each([
    { name: 'an address near 2^32 with a small length', module: moduleOf({ length: 32, address: -16 }), reason: /^skipped: hostileSkin: component-threw: [^\n]+\n$/ },
    { name: 'a length of 0 with such an address', module: moduleOf({ length: 0, address: -16 }), reason: /^skipped: hostileSkin: not-a-picture\n$/ }
  ])('WASM.CONSUMER-1: an address outside the memory is never read: $name', async ({ module, reason }) => {
    expect(WebAssembly.validate(module as BufferSource)).toBe(true)
    const skins = await demoSkins()
    const skin = skinNamed('hostileSkin', module)
    const good = (await drawn(await demoDocuments())).picture

    const { picture, stderr } = await drawn(await demoDocuments(withGhost(skins, skin)))

    expect(stderr).toMatch(reason)
    expectPlainSquare(good, picture)
  })

  it.each([
    { name: 'it imports something', module: moduleOf({ imports: true }), reason: 'module-evaluation-failed' },
    { name: 'it exports no memory', module: moduleOf({ without: 'memory' }), reason: 'module-evaluation-failed' },
    { name: 'it exports no exhausted', module: moduleOf({ without: 'exhausted' }), reason: 'module-evaluation-failed' },
    { name: 'its exhausted is of another type', module: moduleOf({ exhausted: 'i64' }), reason: 'module-evaluation-failed' },
    { name: 'it traps when it starts', module: moduleOf({ starts: 'trapping' }), reason: 'component-threw' }
  ])('WASM.CONSUMER-1, WASM.CONSUMER-3: a module that cannot be used: $name', async ({ module, reason }) => {
    expect(WebAssembly.validate(module as BufferSource)).toBe(true)
    const skin = skinNamed('hostileSkin', module)

    const { picture, stderr } = await drawn(await demoDocuments(withGhost(await demoSkins(), skin)))

    expect(stderr).toMatch(new RegExp(`^skipped: hostileSkin: ${reason}: [^\\n]+\\n$`))
    expectPlainSquare((await drawn(await demoDocuments())).picture, picture)
  })

  it('WASM.CONSUMER-3: a skin that calls itself without end', async () => {
    const skin = skinNamed('deepSkin', await compileSkin(DEEP))

    const { stderr } = await drawn(await demoDocuments(withGhost(await demoSkins(), skin)))

    expect(stderr).toBe('skipped: deepSkin: guard-exhausted: depth (limit 100)\n')
  })

  it('WASM.CONSUMER-1: the memory of a module may grow and move', async () => {
    const attributes: Component['attributes'] = [['text', 'string']]
    const skin: Component = { name: 'growingSkin', type: 'dynamic', attributes, module: await compileSkin(GROWING, attributes) }
    const node = nodeOf(skin, { text: `${'a'.repeat(199_999)}~` })

    const { picture, stderr } = await drawn(await demoDocuments({ player: node, extra: [skin] }))

    expect(stderr).toBe('')
    expect(picture.pixels).toContain('#7ec800')
  })

  it('WASM.CONSUMER-1: a skin gets values of every type', async () => {
    const skin: Component = { name: 'valuesSkin', type: 'dynamic', attributes: VALUES, module: await compileSkin(SHOWING_VALUES, VALUES) }
    const node = nodeOf(skin, {
      off: false,
      on: true,
      names: ['https://a.example/ž', ''],
      related: [{ collection: 'posts', id: 'first' }, { collection: 'posts', id: 'second' }],
      size: -1.5,
      none: []
    })

    const { picture, stderr } = await drawn(await demoDocuments({ player: node, extra: [skin] }))

    expect(stderr).toBe('')
    expect(picture.pixels).toContain('#01a7b2')
  })

  it('WASM.CONSUMER-1: a child that fails is left out', async () => {
    const cast = castOf(await demoSkins())
    const endless = skinNamed('endlessHat', await compileSkin(ENDLESS))
    const ghostWearing = (wears: ReturnType<typeof nodeOf>[]): Parts => ({
      ghosts: [nodeOf(cast.ghost, { color: COLORS.hatted, wears })], extra: [endless]
    })
    const bare = (await drawn(await demoDocuments(ghostWearing([])))).picture

    const { picture, stderr } = await drawn(await demoDocuments(ghostWearing([nodeOf(endless)])))

    expect(stderr).toBe(`skipped: endlessHat: ${FUEL}\n`)
    expect(picture.pixels).toContain(COLORS.hatted)
    expect(picture.pixels).toEqual(bare.pixels)
  })

  it.each(INABILITIES)('WASM.CONSUMER-1: what the program cannot run is refused: $name', async (inability) => {
    const documents = inability.documents(await demoSkins())
    expect(await sdkVerdict(documents)).toMatch(inability.verdict)

    const outcome = await run(documents, '--frame', '0')

    expect(outcome.stderr).toBe(inability.line)
    expect(outcome.status).toBe(1)
    expect(outcome.stdout.length).toBe(0)
  })

  it('WASM.CONSUMER-3: from an address', async () => {
    const documents = await demoDocuments()
    const local = (await drawn(documents)).picture
    const server = await serve(serving(documents))
    try {
      const outcome = await pacman(argsFor(server.address, '--frame', '0'))

      expect(outcome.stderr).toBe('')
      expect(outcome.status).toBe(0)
      expect(pictureOf(outcome.stdout)).toEqual(local)
      expect([...server.requested].sort()).toEqual(DOCUMENT_PATHS.map(path => `${PREFIX}${path}`).sort())
    } finally {
      await server.close()
    }
  })

  it.each(ADDRESS_FAILURES)('WASM.CONSUMER-3: an address that does not serve: $name', async ({ answer, status, line }) => {
    const server = await serve(answer ?? answerWith(200))
    if (answer === undefined) await server.close()
    try {
      const outcome = await pacman(argsFor(server.address, '--frame', '0'))

      expect(outcome.stderr).toMatch(line)
      expect(outcome.status).toBe(status)
      expect(outcome.stdout.length).toBe(0)
      expect(server.requested.filter(path => !path.startsWith(PREFIX))).toEqual([])
    } finally {
      if (answer !== undefined) await server.close()
    }
  })

  it.each(OPTION_FAULTS)('WASM.CONSUMER-3: options: $name', async ({ args }) => {
    const directory = await directoryOf(await demoDocuments())

    const outcome = await pacman(args(directory))

    expect(outcome.stderr).toBe(USAGE)
    expect(outcome.status).toBe(2)
    expect(outcome.stdout.length).toBe(0)
  })

  it('WASM.CONSUMER-3: without a terminal', async () => {
    const outcome = await run(await demoDocuments())

    expect(outcome.stderr).toBe('terminal-too-small: 152 columns and 45 rows are needed\n')
    expect(outcome.status).toBe(2)
    expect(outcome.stdout.length).toBe(0)
  })
})
