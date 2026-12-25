import { describe, it, expect } from 'vitest'

const load = async () => {
  const shared = './search'
  const server = './search.server'
  return { ...await import(/* @vite-ignore */ shared), ...await import(/* @vite-ignore */ server) }
}

const text = (name: string, match = 'prefix', ignoresCase = false) =>
  ({ name, kind: 'text', options: [], textSearch: { match, ignoresCase } })
const choice = (name: string, ...options: unknown[]) => ({ name, kind: 'choice', options })
const numeric = (name: string) => ({ name, kind: 'number', options: [] })
const equalValue = (name: string) => ({ name, kind: 'value', options: [] })

const typed = (field: string, value: string) => ({ field, value })
const equal = (field: string, value: unknown) => ({ field, operator: '==', value })
const term = (field: string, searched: string) => ({ field, text: searched })
const byField = <T extends { field: string }>(entries: T[]): T[] =>
  [...entries].sort((a, b) => a.field.localeCompare(b.field))

async function read (address: string, fields: object[]) {
  const { searchValuesOf, readSearch } = await load()
  return readSearch(searchValuesOf(new URLSearchParams(address)), fields, 'id')
}

async function readValues (values: unknown, fields: object[]) {
  const { readSearch } = await load()
  return readSearch(values, fields, 'id')
}

async function expectRefused (work: () => Promise<unknown>, code: string, field?: string): Promise<void> {
  const error = await work().then(
    () => { throw new Error(`expected ${code}, but the search was read`) },
    (caught: Error & { code?: string, field?: string }) => caught
  )
  expect(error.message).toBe(field === undefined ? code : `${code}: ${field}`)
  expect(error.code).toBe(code)
  expect(error.field).toBe(field)
}

function expectNoSearch (search: { values: unknown[], query: object }): void {
  expect(search.values).toEqual([])
  expect(Object.keys(search.query)).toEqual([])
}

describe('the search of the address', () => {
  it('COLLECTIONS.LIST-7: the address is read as a query', async () => {
    const fields = [text('title'), choice('status', 'draft', 'live'), choice('level', 1, 2), choice('done', true, false), numeric('count'), equalValue('author')]
    const address = 'selectionId=s&search.title=Hel&search.status=draft&search.level=2&search.done=false&search.count=1.5&search.author=a1&search.id=d1'

    const { values, query } = await read(address, fields)

    expect(Object.keys(query).sort()).toEqual(['search', 'where'])
    expect(query.search).toEqual([term('title', 'Hel')])
    expect(byField(query.where)).toEqual([
      equal('author', 'a1'),
      equal('count', 1.5),
      equal('done', false),
      equal('id', 'd1'),
      equal('level', 2),
      equal('status', 'draft')
    ])
    expect(byField(values)).toEqual([
      typed('author', 'a1'),
      typed('count', '1.5'),
      typed('done', 'false'),
      typed('id', 'd1'),
      typed('level', '2'),
      typed('status', 'draft'),
      typed('title', 'Hel')
    ])
  })

  it('COLLECTIONS.LIST-7: spaces are dropped except from options, and nothing is left of an empty value', async () => {
    const { filledIn, readSearch } = await load()
    const fields = [text('title'), numeric('count'), choice('color', ' a', 'b')]
    const padded = [typed('title', '  Hel  '), typed('count', ' 2 '), typed('id', ' d1 '), typed('color', ' a')]
    const trimmed = [typed('color', ' a'), typed('count', '2'), typed('id', 'd1'), typed('title', 'Hel')]

    expect(byField(filledIn(padded, fields))).toEqual(trimmed)
    const { values, query } = readSearch(padded, fields, 'id')
    expect(byField(values)).toEqual(trimmed)
    expect(query.search).toEqual([term('title', 'Hel')])
    expect(byField(query.where)).toEqual([equal('color', ' a'), equal('count', 2), equal('id', 'd1')])

    const blank = [typed('title', '   '), typed('count', '  '), typed('id', ' ')]
    expect(filledIn(blank, fields)).toEqual([])
    expectNoSearch(readSearch(blank, fields, 'id'))
    await expectRefused(async () => await readValues([typed('color', '   ')], fields), 'invalid-search', 'color')
  })

  it('COLLECTIONS.LIST-7: of a repeated parameter only the first counts', async () => {
    const { searchValuesOf } = await load()
    const fields = [text('name')]
    const valuesOf = (address: string): unknown => searchValuesOf(new URLSearchParams(address))

    expect(valuesOf('search.name=a&search.name=b')).toEqual([typed('name', 'a')])
    expect(valuesOf('search.name=&search.name=b')).toEqual([typed('name', '')])
    expect(valuesOf('search.name=+a+')).toEqual([typed('name', ' a ')])
    expect(valuesOf('selectionId=s&searching=1&search=2')).toEqual([])

    expect((await read('search.name=a&search.name=b', fields)).query).toEqual({ search: [term('name', 'a')] })
    expectNoSearch(await read('search.name=&search.name=b', fields))
  })

  it('COLLECTIONS.LIST-7: a field may have any name', async () => {
    const fields = [text('toString'), text('a.b')]

    const { query } = await read('search.toString=x&search.a.b=y', fields)

    expect(byField(query.search)).toEqual([term('a.b', 'y'), term('toString', 'x')])
    for (const name of ['constructor', '__proto__', 'hasOwnProperty']) {
      await expectRefused(async () => await read(`search.${name}=z`, fields), 'unsearchable-field', name)
    }
    await expectRefused(async () => await read('search.toString=x', [text('name')]), 'unsearchable-field', 'toString')
  })

  it('COLLECTIONS.LIST-7: a field that cannot be searched is refused', async () => {
    const fields = [text('name')]

    await expectRefused(async () => await read('search.body=x', fields), 'unsearchable-field', 'body')
    await expectRefused(async () => await read('search.nothing=x', fields), 'unsearchable-field', 'nothing')
    await expectRefused(async () => await read('search.name=a&search.body=x', fields), 'unsearchable-field', 'body')
    expectNoSearch(await read('search.nothing=&search.body=+', fields))
  })

  it('COLLECTIONS.LIST-7: a field that cannot be searched is refused whatever its value', async () => {
    const fields = [text('name')]

    await expectRefused(async () => await readValues([typed('body', 'a\u0000')], fields), 'unsearchable-field', 'body')
    await expectRefused(async () => await read('search.body=a%00', fields), 'unsearchable-field', 'body')
  })

  it('COLLECTIONS.LIST-7: a value the field cannot hold is refused', async () => {
    const fields = [numeric('count'), choice('status', 'draft'), choice('done', true, false), text('title'), equalValue('author')]
    const refused = [
      typed('count', 'x'),
      typed('count', '1e200'),
      typed('count', 'Infinity'),
      typed('status', 'gone'),
      typed('done', 'maybe'),
      typed('title', 'a\u0000'),
      typed('title', '\uD800'),
      typed('author', 'a\u0000'),
      typed('id', 'a\u0000'),
      typed('id', '\uD800')
    ]

    for (const value of refused) {
      await expectRefused(async () => await readValues([value], fields), 'invalid-search', value.field)
    }
  })

  it('COLLECTIONS.LIST-9: what is no list of values is refused', async () => {
    const fields = [text('name')]
    const malformed = [null, 'search.name=a', 5, {}, [null], ['name'], [{ field: 'name' }], [{ value: 'a' }], [{ field: 'name', value: 1 }], [{ field: 1, value: 'a' }]]

    for (const values of malformed) {
      await expectRefused(async () => await readValues(values, fields), 'invalid-search')
    }
    expectNoSearch(await readValues(undefined, fields))
  })

  it('COLLECTIONS.LIST-7: the address keeps its other parameters', async () => {
    const { addressWith } = await load()
    const url = new URL('http://localhost/collections/articles?selectionId=s&search.old=1')

    const address = addressWith(url, [typed('title', 'a&b=c #d'), typed('a.b', '2')])

    expect(address).toMatch(/^\/collections\/articles\?/)
    expect([...new URL(address, url).searchParams].sort()).toEqual([
      ['search.a.b', '2'],
      ['search.title', 'a&b=c #d'],
      ['selectionId', 's']
    ])
    expect(addressWith(url, [])).toBe('/collections/articles?selectionId=s')
  })

  it('COLLECTIONS.LIST-7: the label says how a field matches', async () => {
    const { labelOf } = await load()
    const labels: Array<[string, boolean, string]> = [
      ['prefix', false, 'title starts with, case-sensitive'],
      ['prefix', true, 'title starts with'],
      ['contains', false, 'title contains, case-sensitive'],
      ['contains', true, 'title contains'],
      ['words', false, 'title has the words, case-sensitive'],
      ['words', true, 'title has the words']
    ]

    for (const [match, ignoresCase, label] of labels) expect(labelOf(text('title', match, ignoresCase))).toBe(label)
    for (const field of [choice('status', 'a'), numeric('status'), equalValue('status')]) expect(labelOf(field)).toBe('status is')
  })

  it('COLLECTIONS.LIST-7: the box says how its field matches', async () => {
    const { placeholderOf, hintOf, requirementOf } = await load()
    const texts: Array<[string, string, string, string]> = [
      ['prefix', 'title starts with…', 'Finds a title that starts with this text.', 'title has to start with “Hel”'],
      ['contains', 'title contains…', 'Finds a title that contains this text.', 'title has to contain “Hel”'],
      ['words', 'title has the words…', 'Finds a title that has all these words.', 'title has to have the words “Hel”']
    ]

    for (const [match, placeholder, finds, requirement] of texts) {
      const exact = text('title', match, false)
      const folded = text('title', match, true)

      expect(placeholderOf(exact)).toBe(placeholder)
      expect(placeholderOf(folded)).toBe(placeholder)
      expect(hintOf(exact)).toBe(`${finds} Capital letters matter. Press Enter to search.`)
      expect(hintOf(folded)).toBe(`${finds} Press Enter to search.`)
      expect(requirementOf(exact, 'Hel')).toBe(`${requirement}, with the same capital letters.`)
      expect(requirementOf(folded, 'Hel')).toBe(`${requirement}.`)
    }
  })

  it('COLLECTIONS.LIST-7: the first text field leads, choices are buttons, the rest is under More', async () => {
    const { layoutOf } = await load()
    const title = text('title')
    const body = text('body', 'contains', true)
    const status = choice('status', 'draft')
    const done = choice('done', true, false)

    const { lead, choices, more } = layoutOf([numeric('count'), status, title, body, done, equalValue('author')], 'slug')

    expect(lead).toEqual({ field: 'title', label: 'title starts with, case-sensitive', kind: 'text', textSearch: title.textSearch })
    expect(choices).toEqual([status, done])
    expect(more).toEqual([
      { field: 'count', label: 'count is', kind: 'number' },
      { field: 'body', label: 'body contains', kind: 'text', textSearch: body.textSearch },
      { field: 'author', label: 'author is', kind: 'value' },
      { field: 'slug', label: 'Document id', kind: 'value' }
    ])
  })

  it('COLLECTIONS.LIST-7: without a text field the document id leads', async () => {
    const { layoutOf } = await load()
    const status = choice('status', 'draft')
    const documentId = { field: 'slug', label: 'Document id', kind: 'value' }

    expect(layoutOf([status], 'slug')).toEqual({ lead: documentId, choices: [status], more: [] })
    expect(layoutOf([], 'slug')).toEqual({ lead: documentId, choices: [], more: [] })
  })
})
