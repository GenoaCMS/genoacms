import { describe, it, expect, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'

const ONE_MINUTE = 60_000
const MATCHING_DOCUMENTS = 7
const PAGE_SIZE = 3
const COMPARABLE_VALUES = [5, '9', 'a', true, null]
const OPERATORS = ['==', '!=', '<', '<=', '>', '>=']

const jsonDocument = () => ({
  title: 'Zażółć gęślą jaźń — 日本語 😀',
  count: 1.5,
  flag: false,
  nothing: null,
  tags: ['a', 1, null, true, { deep: [1, { two: 2 }] }],
  meta: { nested: { list: [1, 2], ok: true, absent: null }, text: 'x' }
})

const valueCases = () => [
  { label: 'n5', v: 5 },
  { label: 'n10', v: 10 },
  { label: 's10', v: '10' },
  { label: 's9', v: '9' },
  { label: 'sZ', v: 'Z' },
  { label: 'sa', v: 'a' },
  { label: 'true', v: true },
  { label: 'false', v: false },
  { label: 'null', v: null },
  { label: 'array', v: ['a'] },
  { label: 'object', v: { a: 1 } },
  { label: 'missing' }
]

const REFUSED_VALUES = [
  { data: { tags: [1, Number.NaN] }, path: 'tags.1' },
  { data: { meta: { when: new Date(0) } }, path: 'meta.when' },
  { data: { tags: [undefined] }, path: 'tags.0' }
]

const UNHOLDABLE_VALUES = () => {
  const loop = {}
  loop.self = loop
  return [
    { data: { tags: [[1]] }, path: 'tags.0' },
    { data: { count: 1e200 }, path: 'count' },
    { data: { count: 5e-324 }, path: 'count' },
    { data: { title: 'a\u0000' }, path: 'title' },
    { data: { title: '\uD800' }, path: 'title' },
    { data: { tags: [1, , 3] }, path: 'tags' }, // eslint-disable-line no-sparse-arrays
    { data: { meta: loop }, path: 'meta.self' }
  ]
}

const STRICT_PARAMETERS = {
  null: () => null,
  'a string': () => 'x',
  'a key outside where, search, limit and pageToken': () => ({ conditions: [] }),
  'a sparse where': (run) => ({ where: [, { field: 'run', operator: '==', value: run }] }), // eslint-disable-line no-sparse-arrays
  'a limit of 1001': () => ({ limit: 1001 })
}

const OTHER_DOCUMENTS = 3
const SEARCHED_TEXTS = ['Hello', 'hel', 'ello', 'Hello world', 'Žluť']

const searchableCases = () => [
  { label: 'greeting', v: 'Hello world' },
  { label: 'lower', v: 'hello' },
  { label: 'said', v: 'say Hello' },
  { label: 'help', v: 'Help' },
  { label: 'accented', v: 'Žluť 😀' }
]

const STRINGS_THAT_LOOK_LIKE_OTHER_TYPES = [
  { label: 's1', v: '1' },
  { label: 'strue', v: 'true' },
  { label: 'snull', v: 'null' }
]

const PATTERN_CASES = [
  { label: 'percent', v: '100%' },
  { label: 'hundred', v: '100x' },
  { label: 'underscore', v: 'a_b' },
  { label: 'axb', v: 'axb' },
  { label: 'backslash', v: 'c\\d' }
]

const PATTERN_SEARCHES = [['100%', 'percent'], ['a_b', 'underscore'], ['c\\d', 'backslash']]

const REPEATED_TERM_CASES = [
  { label: 'greeting', v: 'Hello world' },
  { label: 'plain', v: 'Hello' },
  { label: 'help', v: 'Help' }
]

const TERMS_ON_ONE_FIELD = [['Hel', 'Hello'], ['Hello', 'Hel']]

const malformedSearches = (key) => {
  const term = { field: 'v', text: 'a' }
  return {
    'a search that is no array': 'a',
    'a sparse search': [, term], // eslint-disable-line no-sparse-arrays
    'a term that is null': [null],
    'a term that is a string': ['a'],
    'a term without a field': [{ text: 'a' }],
    'a term without a text': [{ field: 'v' }],
    'a field that is no string': [{ field: 1, text: 'a' }],
    'a text that is no string': [{ field: 'v', text: 1 }],
    'an empty text': [{ field: 'v', text: '' }],
    'a lone surrogate': [{ field: 'v', text: '\uD800' }],
    'U+0000': [{ field: 'v', text: 'a\u0000' }],
    'a term on the key': [{ field: key, text: 'a' }]
  }
}

const foldAscii = (text) => text.replace(/[A-Z]/g, letter => letter.toLowerCase())
const wordsOf = (text) => text.split(/[^\p{L}\p{N}\p{M}]+/u).filter(word => word !== '')

function promises (value, text, { match, ignoresCase }) {
  if (typeof value !== 'string') return false
  const [held, sought] = ignoresCase ? [foldAscii(value), foldAscii(text)] : [value, text]
  if (match === 'prefix') return held.startsWith(sought)
  if (match === 'contains') return held.includes(sought)
  const words = wordsOf(sought)
  return words.length > 0 && words.every(word => wordsOf(held).includes(word))
}

const promisedLabels = (cases, text, declared) => cases.filter(data => promises(data.v, text, declared)).map(data => data.label).sort()
const promisedByEveryTerm = (cases, texts, declared) => cases.filter(data => texts.every(text => promises(data.v, text, declared))).map(data => data.label).sort()

const encodedToken = (payload) => Buffer.from(JSON.stringify(payload)).toString('base64url')
const TOKENS_OF_NO_QUERY = [true, null, [], { unrelated: true }]

const ORDERED_STRINGS = ['a', 'é', 'z', 'Ω', '😀', '～']
const ORDERED_NUMBERS = [-2, -0, 0, 1.5]

const MALFORMED_PARAMETERS = {
  'an unknown operator': (run) => ({ where: [{ field: 'run', operator: '~=', value: run }] }),
  'limit 0': () => ({ limit: 0 }),
  'limit 1.5': () => ({ limit: 1.5 }),
  'an array as a value': () => ({ where: [{ field: 'label', operator: '==', value: ['x'] }] }),
  'a forged page token': () => ({ pageToken: 'forged-page-token' })
}

async function rejection (promise) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected a rejection, but the call resolved')
}

const typeOf = (value) => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value

function order (a, b) {
  if (typeof a === 'string') return Buffer.compare(Buffer.from(a), Buffer.from(b))
  return Number(a) - Number(b)
}

function holds (actual, { operator, value }) {
  const type = typeOf(value)
  if (typeOf(actual) !== type) return false
  if (type === 'null') return operator === '=='
  const difference = order(actual, value)
  return { '==': difference === 0, '!=': difference !== 0, '<': difference < 0, '<=': difference <= 0, '>': difference > 0, '>=': difference >= 0 }[operator]
}

const isDocumentNotFound = (error) => error?.name === 'DocumentNotFoundError'
const labelsOf = (documents) => documents.map(document => document.data.label).sort()
const byBytes = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b))

/**
 * Registers the database conformance suite with vitest. Every document the suite creates carries
 * `run: prefix`, and the suite deletes what it created.
 *
 * @param {import('@genoacms/contracts/database').Adapter} adapter
 * @param {{
 *   collection: import('@genoacms/contracts/database').CollectionReference,
 *   prefix: string
 * }} fixture
 */
function runDatabaseConformance (adapter, { collection, prefix }) {
  const key = collection.primaryKey.key
  const declared = collection.schema?.properties
  const fixedFields = declared !== undefined
  const supported = (field) => !fixedFields || Object.hasOwn(declared, field)
  const keptFields = (data) => Object.fromEntries(Object.entries(data).filter(([field]) => supported(field)))

  /** @type {Array<import('@genoacms/contracts/database').DocumentReference<any>>} */
  const created = []
  const create = async (batch, data) => {
    const snapshot = await adapter.createDocument(collection, { run: prefix, batch, ...keptFields(data) })
    created.push(snapshot.reference)
    return snapshot
  }
  const inRun = (batch, ...conditions) => [
    { field: 'run', operator: '==', value: prefix },
    { field: 'batch', operator: '==', value: batch },
    ...conditions
  ]
  const query = async (batch, conditions = [], params = {}) => await adapter.getCollection(collection, { ...params, where: inRun(batch, ...conditions) })
  const labelsMatching = async (batch, ...conditions) => labelsOf((await query(batch, conditions)).documents)
  const labelsFound = async (batch, ...texts) => labelsOf((await query(batch, [], { search: texts.map(text => ({ field: 'v', text })) })).documents)
  const reference = (id) => ({ collection, id })
  const missingReference = () => reference(randomUUID())

  async function removeWhatWasCreated () {
    const failures = []
    const remove = async (documentReference) => {
      try {
        await adapter.deleteDocument(documentReference)
      } catch (error) {
        failures.push(error)
      }
    }
    await Promise.all(created.map(remove))
    try {
      const { documents } = await adapter.getCollection(collection, { where: [{ field: 'run', operator: '==', value: prefix }] })
      await Promise.all(documents.map(async document => await remove(document.reference)))
    } catch (error) {
      failures.push(error)
    }
    if (failures.length > 0) throw failures[0]
  }

  describe('database conformance', { timeout: ONE_MINUTE }, () => {
    afterAll(removeWhatWasCreated, 2 * ONE_MINUTE)

    it('CONTRACT.DATABASE-2: JSON values read back as written', async () => {
      const written = keptFields(jsonDocument())
      const { reference: documentReference } = await create('json', { label: 'json', ...written })
      const read = await adapter.getDocument(documentReference)
      for (const [field, value] of Object.entries(written)) expect(read.data[field], field).toEqual(value)
    })

    it('CONTRACT.DATABASE-2: a value that is not JSON is refused before any request', async () => {
      for (const { data, path } of REFUSED_VALUES) {
        const error = await rejection(create('refused', { label: 'refused', ...data }))
        expect(error.message).toBe(`database/unsupported-value: ${path}`)
      }
      expect(await labelsMatching('refused')).toEqual([])
    })

    it('CONTRACT.DATABASE-3, CONTRACT.DATABASE-4: a created document has a store-assigned ID and its key field', async () => {
      const first = await create('key', { label: 'first', [key]: 'chosen-by-the-caller' })
      const second = await create('key', { label: 'second', [key]: 'chosen-by-the-caller' })
      expect(first.reference.id).toBeTypeOf('string')
      expect(first.reference.id).not.toBe('chosen-by-the-caller')
      expect(first.reference.id).not.toBe(second.reference.id)
      expect(first.reference.collection).toEqual(collection)
      expect(first.data[key]).toBe(first.reference.id)
      expect(second.data[key]).toBe(second.reference.id)
      const read = await adapter.getDocument(first.reference)
      expect(read.reference.id).toBe(first.reference.id)
      expect(read.data[key]).toBe(first.reference.id)
    })

    it('CONTRACT.DATABASE-3: updating the key to another value is refused', async () => {
      const { reference: documentReference } = await create('immutable', { label: 'before' })
      const error = await rejection(adapter.updateDocument(documentReference, { [key]: randomUUID(), label: 'after' }))
      expect(error.message).toBe(`database/key-immutable: ${key}`)
      expect((await adapter.getDocument(documentReference)).data.label).toBe('before')
      await adapter.updateDocument(documentReference, { [key]: documentReference.id, label: 'same key' })
      expect((await adapter.getDocument(documentReference)).data[key]).toBe(documentReference.id)
    })

    it('CONTRACT.DATABASE-5: a missing document reads as undefined', async () => {
      expect(await adapter.getDocument(missingReference())).toBeUndefined()
    })

    it('CONTRACT.DATABASE-6: an update sets the given fields and keeps the others', async () => {
      const original = { label: 'update', title: 'before', count: 1, flag: true, meta: { kept: { deep: 1 }, other: 2 } }
      const { reference: documentReference } = await create('update', original)
      const changes = keptFields({ title: 'after', tags: ['x', 2], meta: { replaced: true } })
      const snapshot = await adapter.updateDocument(documentReference, changes)
      expect(snapshot).toEqual({ reference: documentReference, data: changes })
      const read = (await adapter.getDocument(documentReference)).data
      expect(read).toMatchObject({ label: 'update', run: prefix, batch: 'update' })
      for (const [field, value] of Object.entries(keptFields({ ...original, ...changes }))) expect(read[field], field).toEqual(value)
    })

    it('CONTRACT.DATABASE-6, CONTRACT.DATABASE-12: updating a missing document throws DocumentNotFoundError', async () => {
      const missing = missingReference()
      const error = await rejection(adapter.updateDocument(missing, { run: prefix, batch: 'update-missing', label: 'created by an update' }))
      expect(isDocumentNotFound(error)).toBe(true)
      expect(error.message).toBe(`database/not-found: ${collection.name}/${missing.id}`)
      expect(await adapter.getDocument(missing)).toBeUndefined()
      expect(await labelsMatching('update-missing')).toEqual([])
    })

    it('CONTRACT.DATABASE-7: a document is deleted, and deleting it again is not an error', async () => {
      const { reference: documentReference } = await create('delete', { label: 'deleted' })
      expect(await adapter.deleteDocument(documentReference)).toBeUndefined()
      expect(await adapter.getDocument(documentReference)).toBeUndefined()
      expect(await adapter.deleteDocument(documentReference)).toBeUndefined()
    })

    it('CONTRACT.DATABASE-8: malformed parameters are refused', async () => {
      for (const [name, parameters] of Object.entries(MALFORMED_PARAMETERS)) {
        const error = await rejection(adapter.getCollection(collection, parameters(prefix)))
        expect(error.message, name).toMatch(/^database\/invalid-query: /)
      }
    })

    it('CONTRACT.DATABASE-9: each operator matches by type and value', async () => {
      const cases = valueCases()
      await Promise.all(cases.map(async data => await create('operators', data)))
      const readAsNull = fixedFields
      const valueOf = (data) => Object.hasOwn(data, 'v') ? data.v : readAsNull ? null : Symbol('missing')
      for (const operator of OPERATORS) {
        for (const value of COMPARABLE_VALUES) {
          const condition = { field: 'v', operator, value }
          const expected = cases.filter(data => holds(valueOf(data), condition)).map(data => data.label).sort()
          expect(await labelsMatching('operators', condition), JSON.stringify(condition)).toEqual(expected)
        }
      }
      expect(await labelsMatching('operators', { field: 'v', operator: '<', value: '9' })).toEqual(['s10'])
      expect(await labelsMatching('operators', { field: 'v', operator: '<', value: 'a' })).toEqual(['s10', 's9', 'sZ'])
      expect(await labelsMatching('operators', { field: 'v', operator: '<', value: 10 })).toEqual(['n5'])
    })

    it('CONTRACT.DATABASE-9: conditions combine with AND, and a condition on the key compares the ID', async () => {
      const snapshots = await Promise.all([1, 2, 3].map(async count => await create('combine', { label: `c${count}`, count })))
      const idOf = (label) => snapshots.find(snapshot => snapshot.data.label === label).reference.id
      expect(await labelsMatching('combine', { field: 'count', operator: '>=', value: 2 })).toEqual(['c2', 'c3'])
      expect(await labelsMatching('combine', { field: 'count', operator: '>=', value: 2 }, { field: 'label', operator: '!=', value: 'c3' })).toEqual(['c2'])
      expect(await labelsMatching('combine', { field: 'count', operator: '<', value: 3 }, { field: 'count', operator: '>', value: 1 })).toEqual(['c2'])
      expect(await labelsMatching('combine', { field: key, operator: '==', value: idOf('c2') })).toEqual(['c2'])
      expect(await labelsMatching('combine', { field: key, operator: '!=', value: idOf('c2') })).toEqual(['c1', 'c3'])
      const ids = ['c1', 'c2', 'c3'].map(idOf).sort(byBytes)
      const labelOf = (id) => snapshots.find(snapshot => snapshot.reference.id === id).data.label
      expect(await labelsMatching('combine', { field: key, operator: '>', value: ids[0] })).toEqual(ids.slice(1).map(labelOf).sort())
      expect(await labelsMatching('combine', { field: key, operator: '<=', value: ids[1] })).toEqual(ids.slice(0, 2).map(labelOf).sort())
    })

    it('CONTRACT.DATABASE-10: without a limit one page holds every match and has no next', async () => {
      await Promise.all(Array.from({ length: MATCHING_DOCUMENTS }, async (_, index) => await create('all', { label: `all-${index}` })))
      const page = await query('all')
      expect(page.documents).toHaveLength(MATCHING_DOCUMENTS)
      expect(page.next).toBeUndefined()
    })

    it('CONTRACT.DATABASE-10: pages of a limit hold every match exactly once', async () => {
      const snapshots = await Promise.all(Array.from({ length: MATCHING_DOCUMENTS }, async (_, index) => await create('paged', { label: `page-${index}` })))
      const sizes = []
      const seen = []
      let pageToken
      do {
        const page = await query('paged', [], pageToken === undefined ? { limit: PAGE_SIZE } : { limit: PAGE_SIZE, pageToken })
        sizes.push(page.documents.length)
        seen.push(...page.documents.map(document => document.reference.id))
        pageToken = page.next
        expect(sizes.length).toBeLessThanOrEqual(MATCHING_DOCUMENTS)
      } while (pageToken !== undefined)
      expect([[3, 3, 1], [3, 3, 1, 0]]).toContainEqual(sizes)
      expect([...seen].sort()).toEqual(snapshots.map(snapshot => snapshot.reference.id).sort())
    })

    it('CONTRACT.DATABASE-2, CONTRACT.F-65: values no store can hold are refused before any request', async () => {
      for (const { data, path } of UNHOLDABLE_VALUES()) {
        const error = await rejection(create('unholdable', { label: 'unholdable', ...data }))
        expect(error.message, path).toBe(`database/unsupported-value: ${path}`)
      }
      expect(await labelsMatching('unholdable')).toEqual([])
    })

    it('CONTRACT.DATABASE-3, CONTRACT.F-62, CONTRACT.F-63: the key field is ignored before any check', async () => {
      const created = await create('ignored-key', { label: 'created', [key]: Number.NaN })
      expect(created.data[key]).toBe(created.reference.id)
      const omitted = await create('ignored-key', { label: 'omitted', [key]: undefined })
      expect(omitted.data[key]).toBe(omitted.reference.id)
      await adapter.updateDocument(created.reference, { [key]: undefined, label: 'updated' })
      const read = await adapter.getDocument(created.reference)
      expect(read.data.label).toBe('updated')
      expect(read.data[key]).toBe(created.reference.id)
    })

    it('CONTRACT.DATABASE-5, CONTRACT.DATABASE-7, CONTRACT.F-60: an ID the store cannot hold reads as absent', async () => {
      for (const id of ['', 'a/b']) {
        expect(await adapter.getDocument(reference(id)), JSON.stringify(id)).toBeUndefined()
        expect(await adapter.deleteDocument(reference(id)), JSON.stringify(id)).toBeUndefined()
      }
    })

    it('CONTRACT.DATABASE-8, CONTRACT.F-64: parameters are checked strictly', async () => {
      for (const [name, parameters] of Object.entries(STRICT_PARAMETERS)) {
        const error = await rejection(adapter.getCollection(collection, parameters(prefix)))
        expect(error.message, name).toMatch(/^database\/invalid-query: /)
      }
      for (const payload of TOKENS_OF_NO_QUERY) {
        const params = { where: inRun('strict', { field: 'count', operator: '>=', value: 0 }), limit: 1, pageToken: encodedToken(payload) }
        const error = await rejection(adapter.getCollection(collection, params))
        expect(error.message, JSON.stringify(payload)).toMatch(/^database\/invalid-query: /)
      }
      expect((await query('strict', [], { limit: 1000 })).documents).toEqual([])
    })

    it('CONTRACT.DATABASE-9, CONTRACT.F-66: strings order by UTF-8 bytes and numbers by value, signs included', async () => {
      const labelled = [...ORDERED_STRINGS, ...ORDERED_NUMBERS].map(v => ({ label: `v:${Object.is(v, -0) ? '-0' : String(v)}`, v }))
      await Promise.all(labelled.map(async data => await create('ordering', data)))
      const labelsWhere = (operator, value) => labelsMatching('ordering', { field: 'v', operator, value })
      const among = (values) => labelled.filter(({ v }) => values.some(candidate => Object.is(candidate, v))).map(data => data.label).sort()
      expect(await labelsWhere('<', 'é')).toEqual(among(['a', 'z']))
      expect(await labelsWhere('>=', 'é')).toEqual(among(['é', 'Ω', '😀', '～']))
      expect(await labelsWhere('<', 'Ω')).toEqual(among(['a', 'z', 'é']))
      expect(await labelsWhere('>', '～')).toEqual(among(['😀']))
      expect(await labelsWhere('<', '😀')).toEqual(among(['a', 'z', 'é', 'Ω', '～']))
      expect(await labelsWhere('<', 0)).toEqual(among([-2]))
      expect(await labelsWhere('>=', 0)).toEqual(among([-0, 0, 1.5]))
      expect(await labelsWhere('<', -1)).toEqual(among([-2]))
      expect(await labelsWhere('>', -1)).toEqual(among([-0, 0, 1.5]))
      expect(await labelsWhere('<=', -2)).toEqual(among([-2]))
      expect(await labelsWhere('==', 0)).toEqual(among([-0, 0]))
      expect(await labelsWhere('>=', 1.5)).toEqual(among([1.5]))
    })

    it('CONTRACT.DATABASE-10, CONTRACT.F-66: paging holds with an inequality, a limit of 1 and a limit above the matches', async () => {
      await Promise.all(Array.from({ length: MATCHING_DOCUMENTS }, async (_, n) => await create('inequality', { label: `inequality-${n}` })))
      const order = (await query('inequality')).documents.map(document => document.reference.id)
      // CONTRACT.F-71
      await Promise.all(order.map(async (id, position) => await adapter.updateDocument(reference(id), keptFields({ count: (position + 2) % MATCHING_DOCUMENTS }))))
      const matching = order.slice(0, MATCHING_DOCUMENTS - 2).sort()
      const inequality = [{ field: 'count', operator: '>=', value: 2 }]
      const sizes = []
      const seen = []
      let pageToken
      do {
        const page = await query('inequality', inequality, pageToken === undefined ? { limit: 1 } : { limit: 1, pageToken })
        sizes.push(page.documents.length)
        seen.push(...page.documents.map(document => document.reference.id))
        pageToken = page.next
        expect(sizes.length).toBeLessThanOrEqual(MATCHING_DOCUMENTS)
      } while (pageToken !== undefined)
      expect([[1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 0]]).toContainEqual(sizes)
      expect([...seen].sort()).toEqual(matching)
      const whole = await query('inequality', inequality, { limit: 50 })
      expect(whole.documents.map(document => document.reference.id).sort()).toEqual(matching)
      expect(whole.next).toBeUndefined()
    })

    it('CONTRACT.DATABASE-9: an equal key combines with a comparison of another field', async () => {
      await create('equal-key', { label: 'one', count: 1 })
      const { reference: second } = await create('equal-key', { label: 'two', count: 2 })
      const theSecond = { field: key, operator: '==', value: second.id }
      expect(await labelsMatching('equal-key', theSecond, { field: 'count', operator: '>=', value: 2 })).toEqual(['two'])
      expect(await labelsMatching('equal-key', theSecond, { field: 'count', operator: '<', value: 2 })).toEqual([])
    })

    it('CONTRACT.DATABASE-8: malformed search terms are refused', async () => {
      for (const [name, search] of Object.entries(malformedSearches(key))) {
        const error = await rejection(adapter.getCollection(collection, { where: inRun('refused-search'), search }))
        expect(error.message, name).toMatch(/^database\/invalid-query: /)
      }
    })

    it('CONTRACT.DATABASE-13: a search term matches as the adapter declares', async () => {
      const cases = searchableCases()
      await Promise.all(cases.map(async data => await create('search', data)))
      const declared = adapter.textSearch(collection, 'v')
      expect(['prefix', 'contains', 'words']).toContain(declared.match)
      expect(declared.ignoresCase).toBeTypeOf('boolean')
      for (const text of SEARCHED_TEXTS) {
        expect(await labelsFound('search', text), text).toEqual(promisedLabels(cases, text, declared))
      }
      expect(await labelsFound('search', 'Hello')).toContain('greeting')
      expect(adapter.textSearch(collection, 'v')).toEqual(declared)
    })

    it('CONTRACT.DATABASE-13: a value that is no string matches no term', async () => {
      const cases = [...valueCases(), ...STRINGS_THAT_LOOK_LIKE_OTHER_TYPES]
      await Promise.all(cases.map(async data => await create('strings', data)))
      const declared = adapter.textSearch(collection, 'v')
      for (const text of ['1', 'true', 'null']) {
        expect(await labelsFound('strings', text), text).toEqual(promisedLabels(cases, text, declared))
      }
    })

    it('CONTRACT.DATABASE-13: pattern characters are matched as themselves', async () => {
      await Promise.all(PATTERN_CASES.map(async data => await create('patterns', data)))
      for (const [text, label] of PATTERN_SEARCHES) expect(await labelsFound('patterns', text), text).toEqual([label])
    })

    it('CONTRACT.DATABASE-10, CONTRACT.DATABASE-13: a search combines with conditions and pages', async () => {
      await Promise.all(Array.from({ length: MATCHING_DOCUMENTS + OTHER_DOCUMENTS }, async () => await create('searched-pages', { label: 'searched', v: 'needle' })))
      await create('searched-elsewhere', { label: 'elsewhere', v: 'needle' })
      const order = (await query('searched-pages')).documents.map(document => document.reference.id)
      // CONTRACT.F-71
      await Promise.all(order.slice(MATCHING_DOCUMENTS).map(async id => await adapter.updateDocument(reference(id), keptFields({ v: 'other' }))))
      const search = [{ field: 'v', text: 'needle' }]
      const sizes = []
      const seen = []
      let pageToken
      do {
        const page = await query('searched-pages', [], pageToken === undefined ? { search, limit: PAGE_SIZE } : { search, limit: PAGE_SIZE, pageToken })
        sizes.push(page.documents.length)
        seen.push(...page.documents.map(document => document.reference.id))
        pageToken = page.next
        expect(sizes.length).toBeLessThanOrEqual(MATCHING_DOCUMENTS)
      } while (pageToken !== undefined)
      expect([[3, 3, 1], [3, 3, 1, 0]]).toContainEqual(sizes)
      expect([...seen].sort()).toEqual(order.slice(0, MATCHING_DOCUMENTS).sort())
    })

    it('CONTRACT.DATABASE-13: every search term has to match', async () => {
      await Promise.all(REPEATED_TERM_CASES.map(async data => await create('terms', data)))
      const declared = adapter.textSearch(collection, 'v')
      for (const texts of TERMS_ON_ONE_FIELD) {
        expect(await labelsFound('terms', ...texts), texts.join(' and ')).toEqual(promisedByEveryTerm(REPEATED_TERM_CASES, texts, declared))
      }
    })
  })
}

export { runDatabaseConformance }
