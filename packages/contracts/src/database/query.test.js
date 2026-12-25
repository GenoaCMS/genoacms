import { describe, it, expect } from 'vitest'

const queryModule = './query.js'
const load = async () => await import(/* @vite-ignore */ queryModule)

const INVALID = /^database\/invalid-query: /
const condition = (operator, value, field = 'a') => ({ field, operator, value })
const holdsFor = async (data, ...conditions) => (await load()).matches(data, conditions)

describe('checkQuery', () => {
  it('CONTRACT.DATABASE-8: checkQuery refuses what the types do not allow', async () => {
    const { checkQuery } = await load()
    const valid = [
      undefined,
      {},
      { limit: 1 },
      { where: [] },
      { where: ['==', '!=', '<', '<=', '>', '>='].map(operator => condition(operator, 1)) },
      { where: [condition('==', 'x'), condition('!=', true), condition('==', null), condition('>', -0.5)], limit: 10, pageToken: 'token' }
    ]
    for (const params of valid) expect(() => checkQuery(params), JSON.stringify(params)).not.toThrow()
    const invalid = [
      { where: [condition('~=', 1)] },
      { where: [condition('in', 1)] },
      { where: [condition(undefined, 1)] },
      { where: [condition('==', ['x'])] },
      { where: [condition('==', { a: 1 })] },
      { where: [condition('==', undefined)] },
      { where: [condition('==', Number.NaN)] },
      { where: [condition('==', Number.POSITIVE_INFINITY)] },
      { where: [{ operator: '==', value: 1 }] },
      { where: [condition('==', 1, 7)] },
      { where: [null] },
      { where: condition('==', 1) },
      { where: 'a == 1' },
      { limit: 0 },
      { limit: -1 },
      { limit: 1.5 },
      { limit: '3' },
      { limit: Number.NaN },
      { limit: Number.POSITIVE_INFINITY },
      { pageToken: 3 },
      { pageToken: ['x'] }
    ]
    for (const params of invalid) expect(() => checkQuery(params), JSON.stringify(params)).toThrow(INVALID)
  })
})

describe('checkValues', () => {
  it('CONTRACT.DATABASE-2: checkValues names the first value that is not JSON by its dotted path', async () => {
    const { checkValues } = await load()
    expect(() => checkValues({ a: 1, b: [null, 'x', { c: true }], d: undefined })).not.toThrow()
    expect(() => checkValues({ a: Number.NaN })).toThrow('database/unsupported-value: a')
    expect(() => checkValues({ a: Number.POSITIVE_INFINITY })).toThrow('database/unsupported-value: a')
    expect(() => checkValues({ a: { b: [1, new Date(0)] } })).toThrow('database/unsupported-value: a.b.1')
    expect(() => checkValues({ a: [undefined] })).toThrow('database/unsupported-value: a.0')
    expect(() => checkValues({ a: 10n })).toThrow('database/unsupported-value: a')
    expect(() => checkValues({ a: new Map() })).toThrow('database/unsupported-value: a')
    expect(() => checkValues({ a: () => {} })).toThrow('database/unsupported-value: a')
    expect(() => checkValues({ ok: 1, first: new Date(0), second: Number.NaN })).toThrow('database/unsupported-value: first')
  })
})

describe('the subset of values and the strict parameters', () => {
  const circular = () => { const loop = {}; loop.self = loop; return { meta: loop } }
  const sparse = () => ({ tags: [1, , 3] }) // eslint-disable-line no-sparse-arrays

  it('CONTRACT.DATABASE-2, CONTRACT.DATABASE-8, CONTRACT.F-64, CONTRACT.F-65: checkValues and checkQuery follow the subset and the strict parameters', async () => {
    const { checkValues, checkQuery } = await load()
    const shared = { a: 1 }
    const holdable = [
      { n: 1e126 }, { n: -1e126 }, { n: 1e-130 }, { n: 0 }, { n: -0 }, { n: 1.5 }, { s: 'Zażółć 😀' }, { tags: [1, { deep: [2] }] },
      { x: shared, y: shared }
    ]
    for (const data of holdable) expect(() => checkValues(data), JSON.stringify(data)).not.toThrow()
    const unholdable = [
      [{ tags: [[1]] }, 'tags.0'],
      [{ n: 1e200 }, 'n'],
      [{ n: 1e127 }, 'n'],
      [{ n: 5e-324 }, 'n'],
      [{ n: 1e-131 }, 'n'],
      [{ title: 'a\u0000' }, 'title'],
      [{ title: '\uD800' }, 'title'],
      [sparse(), 'tags'],
      [circular(), 'meta.self']
    ]
    for (const [data, path] of unholdable) expect(() => checkValues(data), path).toThrow(`database/unsupported-value: ${path}`)

    const invalid = [null, 'x', 5, [], { conditions: [] }, { startAfter: { field: 'a', value: 'b' } }, { where: [], extra: 1 },
      { where: [, condition('==', 1)] }, { limit: 1001 }, { limit: 1e21 }] // eslint-disable-line no-sparse-arrays
    for (const params of invalid) expect(() => checkQuery(params), JSON.stringify(params)).toThrow(INVALID)
    expect(() => checkQuery({ limit: 1000 })).not.toThrow()
  })
})

describe('matches', () => {
  it('CONTRACT.DATABASE-9: matches follows the type and order rules', async () => {
    expect(await holdsFor({ a: 2 }, condition('<', 10))).toBe(true)
    expect(await holdsFor({ a: 10 }, condition('<', 9))).toBe(false)
    expect(await holdsFor({ a: 2 }, condition('==', 2))).toBe(true)
    expect(await holdsFor({ a: 2 }, condition('!=', 2))).toBe(false)
    expect(await holdsFor({ a: 2 }, condition('<=', 2), condition('>=', 2))).toBe(true)
    expect(await holdsFor({ a: 2 }, condition('>', 2))).toBe(false)
    expect(await holdsFor({ a: '10' }, condition('<', '9'))).toBe(true)
    expect(await holdsFor({ a: 'Z' }, condition('<', 'a'))).toBe(true)
    expect(await holdsFor({ a: 'a' }, condition('>', 'Z'))).toBe(true)
    expect(await holdsFor({ a: '\u{1F600}' }, condition('>', '～'))).toBe(true)
    expect(await holdsFor({ a: 'é' }, condition('>', 'z'))).toBe(true)
    expect(await holdsFor({ a: false }, condition('<', true))).toBe(true)
    expect(await holdsFor({ a: true }, condition('<=', false))).toBe(false)
    expect(await holdsFor({ a: true }, condition('==', true))).toBe(true)
  })

  it('CONTRACT.DATABASE-9: matches treats null, missing fields, other types and compound values as matching nothing', async () => {
    expect(await holdsFor({ a: null }, condition('==', null))).toBe(true)
    expect(await holdsFor({ a: null }, condition('!=', null))).toBe(false)
    expect(await holdsFor({ a: 1 }, condition('!=', null))).toBe(false)
    for (const operator of ['<', '<=', '>', '>=']) expect(await holdsFor({ a: null }, condition(operator, null)), operator).toBe(false)
    expect(await holdsFor({}, condition('==', null))).toBe(false)
    expect(await holdsFor({}, condition('!=', 1))).toBe(false)
    expect(await holdsFor({ a: '5' }, condition('==', 5))).toBe(false)
    expect(await holdsFor({ a: '5' }, condition('!=', 5))).toBe(false)
    expect(await holdsFor({ a: 1 }, condition('==', true))).toBe(false)
    expect(await holdsFor({ a: ['x'] }, condition('==', 'x'))).toBe(false)
    expect(await holdsFor({ a: ['x'] }, condition('!=', 'x'))).toBe(false)
    expect(await holdsFor({ a: { b: 1 } }, condition('!=', 1))).toBe(false)
  })

  it('CONTRACT.DATABASE-9: matches combines conditions with AND, and compares the key field like any field', async () => {
    expect(await holdsFor({ a: 5, b: 'x' })).toBe(true)
    expect(await holdsFor({ a: 5, b: 'x' }, condition('>', 1), condition('==', 'x', 'b'))).toBe(true)
    expect(await holdsFor({ a: 5, b: 'x' }, condition('>', 1), condition('==', 'y', 'b'))).toBe(false)
    expect(await holdsFor({ id: 'k2', a: 5 }, condition('>', 'k1', 'id'))).toBe(true)
    expect(await holdsFor({ id: 'k2', a: 5 }, condition('==', 'k1', 'id'))).toBe(false)
  })
})

describe('page tokens', () => {
  it('CONTRACT.DATABASE-10: a token round-trips and a forged one is refused', async () => {
    const { encodeToken, decodeToken } = await load()
    const values = [{ values: [1, 'a'], id: 'x' }, { id: 'ü/ \u{1F600}' }, null, [1, [2, { a: null }]], 'text', 5]
    for (const value of values) {
      const token = encodeToken(value)
      expect(token, JSON.stringify(value)).toMatch(/^[A-Za-z0-9_-]+$/)
      expect(decodeToken(token)).toEqual(value)
    }
    const forged = ['', 'forged', 'not a token!', Buffer.from('not json').toString('base64url'), Buffer.from('{"id":').toString('base64url'), 5, null, undefined]
    for (const token of forged) expect(() => decodeToken(token), String(token)).toThrow('database/invalid-query: unknown page token')
  })
})

const searchFor = (text, field = 'a') => ({ field, text })
const refusal = (reason) => new Error(`database/invalid-query: ${reason}`)
const declared = (match, ignoresCase) => () => ({ match, ignoresCase })

const isMatch = async (data, text, textSearch, field = 's') =>
  (await load()).matchesSearch(data, [searchFor(text, field)], textSearch)

const seededRandom = (seed) => {
  let state = seed
  return () => {
    state = (state + 0x6D2B79F5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

const GENERATOR_SEED = 77
const GENERATED_CASES = 20_000
const CHARACTERS = ['a', 'b', 'A', 'z', 'é', '%', '_', '\\', '\u{D7FF}', '\u{E000}', '\u{E001}', '\u{FFFF}', '\u{10000}', '😀', '\u{10FFFE}', '\u{10FFFF}']

const nextCharacter = (character) => {
  const code = character.codePointAt(0)
  if (code === 0x10FFFF) return ''
  return String.fromCodePoint(code === 0xD7FF ? 0xE000 : code + 1)
}

function prefixCases () {
  const random = seededRandom(GENERATOR_SEED)
  const below = (limit) => Math.floor(random() * limit)
  const characters = (minimum, maximum) =>
    Array.from({ length: minimum + below(maximum - minimum + 1) }, () => CHARACTERS[below(CHARACTERS.length)]).join('')
  const beginningOf = (text) => [...text].slice(0, -1).join('')
  const lastOf = (text) => [...text].at(-1)
  const strings = [
    text => text + characters(0, 2),
    () => characters(0, 4),
    text => beginningOf(text) + characters(0, 2),
    text => beginningOf(text) + nextCharacter(lastOf(text)) + characters(0, 1),
    text => beginningOf(beginningOf(text)) + nextCharacter(lastOf(beginningOf(text)) ?? 'a')
  ]
  return Array.from({ length: GENERATED_CASES }, () => {
    const text = characters(1, 3)
    return { text, string: strings[below(strings.length)](text) }
  })
}

describe('searching', () => {
  it('CONTRACT.DATABASE-8: checkQuery refuses what is not a search term', async () => {
    const { checkQuery } = await load()
    const term = searchFor('x')
    for (const params of [{ search: [] }, { search: [term, searchFor(' ', 'b'), searchFor('%_\\ 😀')] }]) {
      expect(() => checkQuery(params, 'id'), JSON.stringify(params)).not.toThrow()
    }
    expect(() => checkQuery({ search: [searchFor('x', 'id')] })).not.toThrow()

    const notDense = [null, 'x', 5, {}, { 0: term, length: 1 }, [, term], [term, , term]] // eslint-disable-line no-sparse-arrays
    for (const search of notDense) {
      expect(() => checkQuery({ search }, 'id'), JSON.stringify(search)).toThrow(refusal('search is not a dense array'))
    }

    const notTerms = [null, undefined, 'x', 5, [], {}, { field: 'a' }, { text: 'x' }, { field: 1, text: 'x' }, { field: 'a', text: 1 }, { field: 'a', text: null }]
    for (const candidate of notTerms) {
      expect(() => checkQuery({ search: [term, candidate] }, 'id'), JSON.stringify(candidate)).toThrow(refusal('search[1] is not a search term'))
    }

    for (const text of ['', 'a\u0000', '\uD800', 'a\uDC00b']) {
      expect(() => checkQuery({ search: [term, searchFor(text)] }, 'id'), JSON.stringify(text)).toThrow(refusal('search[1].text is not a searchable text'))
    }

    expect(() => checkQuery({ search: [term, searchFor('x', 'id')] }, 'id')).toThrow(refusal('search[1].field is the key'))
    expect(() => checkQuery({ search: [searchFor('x', 'slug')] }, 'slug')).toThrow(refusal('search[0].field is the key'))
  })

  it('CONTRACT.DATABASE-8: checkQuery refuses a function as a term, as it does as a condition', async () => {
    const { checkQuery } = await load()
    const callable = Object.assign(() => {}, { field: 'a', text: 'x', operator: '==', value: 1 })

    expect(() => checkQuery({ search: [callable] }, 'id')).toThrow(refusal('search[0] is not a search term'))
    expect(() => checkQuery({ where: [callable] }, 'id')).toThrow(refusal('where[0] is not a condition'))
  })

  it('CONTRACT.DATABASE-13: matchesSearch matches as declared', async () => {
    const { matchesSearch } = await load()
    const data = { s: 'Hello World', n: 1, z: null, l: ['Hello'] }
    const texts = ['Hello', 'hello', 'Hel', 'hel', 'llo Wo', 'LLO wO', 'World', 'world', 'World Hello', 'Hello World', 'Help']
    const outcomes = [
      ['prefix', false, ['Hello', 'Hel', 'Hello World']],
      ['prefix', true, ['Hello', 'hello', 'Hel', 'hel', 'Hello World']],
      ['contains', false, ['Hello', 'Hel', 'llo Wo', 'World', 'Hello World']],
      ['contains', true, ['Hello', 'hello', 'Hel', 'hel', 'llo Wo', 'LLO wO', 'World', 'world', 'Hello World']],
      ['words', false, ['Hello', 'World', 'World Hello', 'Hello World']],
      ['words', true, ['Hello', 'hello', 'World', 'world', 'World Hello', 'Hello World']]
    ]

    for (const [match, ignoresCase, matching] of outcomes) {
      const textSearch = declared(match, ignoresCase)
      const label = `${match}, ignoresCase ${ignoresCase}`
      for (const text of texts) expect(await isMatch(data, text, textSearch), `${label}: ${text}`).toBe(matching.includes(text))
      for (const [field, text] of [['n', '1'], ['z', 'null'], ['l', 'Hello'], ['missing', 'Hello'], ['missing', 'undefined']]) {
        expect(await isMatch(data, text, textSearch, field), `${label}: ${field}`).toBe(false)
      }
      for (const [stored, text] of [['100x', '100%'], ['axb', 'a_b'], ['cd', 'c\\d'], ['ab', 'a.'], ['ab', '.*']]) {
        expect(await isMatch({ s: stored }, text, textSearch), `${label}: ${text} in ${stored}`).toBe(false)
      }
      for (const text of ['100%', 'a_b', 'c\\d']) expect(await isMatch({ s: text }, text, textSearch), `${label}: ${text}`).toBe(true)
      expect(await isMatch({ s: 'Žluť' }, 'žluť', textSearch), `${label}: a letter outside A to Z`).toBe(false)
      expect(await isMatch({ s: 'Žluť' }, 'ŽLUť', textSearch), `${label}: A to Z`).toBe(ignoresCase)
    }

    const words = declared('words', false)
    for (const [stored, text] of [['snake_case, e-mail', 'mail case'], ['ab12 (cd)', 'cd ab12'], ['日本語 です', 'です']]) {
      expect(await isMatch({ s: stored }, text, words), text).toBe(true)
    }
    expect(await isMatch({ s: 'ab12' }, 'ab', words)).toBe(false)

    const perField = (field) => ({ match: field === 's' ? 'prefix' : 'contains', ignoresCase: false })
    const both = { s: 'Hello World', t: 'Hello World' }
    expect(matchesSearch(both, [], perField)).toBe(true)
    expect(matchesSearch(both, [searchFor('Hel', 's'), searchFor('World', 't')], perField)).toBe(true)
    expect(matchesSearch(both, [searchFor('World', 's'), searchFor('World', 't')], perField)).toBe(false)
    expect(matchesSearch(both, [searchFor('Hel', 's'), searchFor('Help', 't')], perField)).toBe(false)
  })

  it('CONTRACT.DATABASE-13: words without a word match nothing', async () => {
    for (const ignoresCase of [false, true]) {
      for (const text of ['!!!', ' ', '_-_', '—', '😀']) {
        for (const stored of ['!!!', 'Hello', '', `a ${text} b`]) {
          expect(await isMatch({ s: stored }, text, declared('words', ignoresCase)), `${text} in ${stored}`).toBe(false)
        }
      }
    }
  })

  it('CONTRACT.DATABASE-13: a combining mark belongs to its word', async () => {
    const zlut = 'Žluť'.normalize('NFD')
    const hindi = 'हिन्दी'.normalize('NFD')
    expect([...zlut]).toHaveLength(6)
    expect([...hindi]).toHaveLength(6)

    for (const ignoresCase of [false, true]) {
      for (const [stored, part] of [[zlut, 'lut'], [hindi, 'ह']]) {
        const data = { s: `a ${stored} b` }
        expect(await isMatch(data, part, declared('words', ignoresCase)), `${part} in ${stored}`).toBe(false)
        expect(await isMatch(data, stored, declared('words', ignoresCase)), stored).toBe(true)
      }
    }
  })

  it('CONTRACT.DATABASE-13: prefixConditions hold exactly for the strings that start with the text', async () => {
    const { prefixConditions, matches } = await load()
    const atLeast = (value) => ({ field: 't', operator: '>=', value })
    const lessThan = (value) => ({ field: 't', operator: '<', value })
    const bounds = [
      ['Hel', 'Hem'],
      ['a\u{D7FF}', 'a\u{E000}'],
      ['a\u{FFFF}', 'a\u{10000}'],
      ['a\u{10FFFF}', 'b'],
      ['ab\u{10FFFF}\u{10FFFF}', 'ac'],
      ['😀', '😁']
    ]
    for (const [text, bound] of bounds) {
      expect(prefixConditions(searchFor(text, 't')), text).toEqual([atLeast(text), lessThan(bound)])
    }
    for (const text of ['\u{10FFFF}', '\u{10FFFF}\u{10FFFF}']) {
      expect(prefixConditions(searchFor(text, 't')), text).toEqual([atLeast(text)])
    }

    const cases = prefixCases()
    const starting = cases.filter(({ string, text }) => string.startsWith(text))
    expect(starting.length).toBeGreaterThan(GENERATED_CASES / 10)
    expect(cases.length - starting.length).toBeGreaterThan(GENERATED_CASES / 10)

    const wrong = cases.filter(({ string, text }) => matches({ t: string }, prefixConditions(searchFor(text, 't'))) !== string.startsWith(text))
    expect(wrong.slice(0, 5)).toEqual([])
  })
})
