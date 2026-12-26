import { runInNewContext } from 'node:vm'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { prepare, render } from './testing/render.js'
import { variable } from './testing/shapes.js'

interface Applied { name: string, expression: string, passthrough?: Record<string, unknown>, shown: string }

const applied = (expression: string, shown: string, passthrough: Record<string, unknown> = {}): Applied =>
  ({ name: `${expression} ${JSON.stringify(passthrough)}`, expression, passthrough, shown })

const nil = (expression: string, passthrough: Record<string, unknown> = {}): Applied => applied(expression, 'nil', passthrough)

const list = (expression: string, items: string[], passthrough: Record<string, unknown> = {}): Applied =>
  applied(expression, items.map(item => `[${item}]`).join(''), passthrough)

const holding = (v: unknown): Record<string, unknown> => ({ v })

const valueShown = async ({ expression, passthrough }: Applied): Promise<string> => {
  const body = `{% assign r = ${expression} %}{% if r == nil %}nil{% else %}{{ r }}{% endif %}`
  return (await render(body, { passthrough })).text
}

const itemsShown = async ({ expression, passthrough }: Applied): Promise<string> => {
  const body = `{% assign r = ${expression} %}{% for item in r %}[{{ item }}]{% endfor %}`
  return (await render(body, { passthrough })).text
}

const shownOf = async (each: Applied): Promise<string> =>
  each.shown.startsWith('[') ? await itemsShown(each) : await valueShown(each)

// LIQUID.FILTER-1
const KINDS: Applied[] = [
  applied('passthrough.v | upcase', 'AB', holding('Ab')),
  applied("passthrough.v | append: 'x'", '1.5x', holding(1.5)),
  applied("passthrough.v | append: 'x'", 'truex', holding(true)),
  applied('passthrough.v | upcase', 'A1TRUEB', holding(['a', 1, true, ['b'], null])),
  applied("passthrough.v | append: 'x'", 'x', holding(null)),
  applied("passthrough.v | append: 'x'", 'x', holding({ a: 1 })),
  applied("'a' | append: 5", 'a5'),
  applied('passthrough.v | plus: 0', '5', holding(5)),
  applied('passthrough.v | plus: 0', '-5', holding('-5')),
  applied('passthrough.v | plus: 0', '3.14', holding('3.14')),
  applied('passthrough.v | plus: 0', '7', holding(' \n7\t ')),
  applied('passthrough.v | plus: 0', '0', holding('1e3')),
  applied('passthrough.v | plus: 0', '0', holding('0x10')),
  applied('passthrough.v | plus: 0', '0', holding('5px')),
  applied('passthrough.v | plus: 0', '0', holding('Infinity')),
  applied('passthrough.v | plus: 0', '0', holding('')),
  applied('passthrough.v | plus: 0', '0', holding(true)),
  applied('passthrough.v | plus: 0', '0', holding(null)),
  applied('passthrough.v | plus: 0', '0', holding([5])),
  applied('passthrough.v | plus: 0', '0', holding({})),
  applied("1 | plus: '2'", '3'),
  list('passthrough.v | reverse', ['2', '1'], holding([1, 2])),
  list('passthrough.v | reverse', ['5'], holding(5)),
  list('passthrough.v | reverse', ['ab'], holding('ab')),
  applied('passthrough.v | reverse | size', '0', holding(null)),
  applied('passthrough.v | first', '5', holding(5))
]

// LIQUID.FILTER-2
const TEXT_FILTERS: Applied[] = [
  applied("'a' | append: 'b'", 'ab'),
  applied("'a' | prepend: 'b'", 'ba'),
  applied("'' | append: 'b'", 'b'),
  applied("'hELLO wORLD' | capitalize", 'Hello world'),
  applied("'éCOLE' | capitalize", 'École'),
  applied("'😀ABC' | capitalize", '😀abc'),
  applied("'\u{10428}AB' | capitalize", '\u{10400}ab'),
  applied("'' | capitalize", ''),
  applied("'ÀbC' | downcase", 'àbc'),
  applied("'straße i' | upcase", 'STRASSE I'),
  applied("'' | upcase", ''),
  applied('passthrough.v | strip', 'a b', holding('  \n a b \t ')),
  applied("'banana' | replace: 'a', 'o'", 'bonono'),
  applied("'aaaa' | replace: 'aa', 'b'", 'bb'),
  applied("'a.c' | replace: '.', '-'", 'a-c'),
  applied("'banana' | replace: 'a', '$&'", 'b$&n$&n$&'),
  applied("'abc' | replace: '', 'x'", 'abc'),
  applied("'banana' | remove: 'an'", 'ba'),
  applied("'a😀b😀' | remove: '😀'", 'ab'),
  applied("'abc' | remove: ''", 'abc'),
  applied("'hello' | slice: 1", 'e'),
  applied("'hello' | slice: 1, 3", 'ell'),
  applied("'hello' | slice: -3, 2", 'll'),
  applied("'hello' | slice: -5", 'h'),
  applied("'hello' | slice: -6, 2", ''),
  applied("'hello' | slice: 5", ''),
  applied("'hello' | slice: 100, 2", ''),
  applied("'hello' | slice: 0, 0", ''),
  applied("'hello' | slice: 0, -1", ''),
  applied("'hello' | slice: 0, 100", 'hello'),
  applied("'a😀b' | slice: 1", '😀'),
  applied("'a😀b' | slice: -2, 2", '😀b'),
  applied("'' | slice: 0", ''),
  list("'a,b,c' | split: ','", ['a', 'b', 'c']),
  list("',a,' | split: ','", ['', 'a', '']),
  list("'abc' | split: 'x'", ['abc']),
  list("'a😀' | split: ''", ['a', '😀']),
  applied("'' | split: '' | size", '0'),
  applied("'' | split: ',' | size", '0'),
  applied("'Hello World' | truncate: 8", 'Hello...'),
  applied("'Hello World' | truncate: 11", 'Hello World'),
  applied("'Hello World' | truncate: 20", 'Hello World'),
  applied("'Hello World' | truncate: 8, '!'", 'Hello W!'),
  applied("'Hello World' | truncate: 5, ''", 'Hello'),
  applied("'Hello World' | truncate: 3", '...'),
  applied("'Hello World' | truncate: 2", '...'),
  applied("'Hello World' | truncate: 0", '...'),
  applied("'Hello World' | truncate: -1", '...'),
  applied("'hi' | truncate: 2", 'hi'),
  applied("'' | truncate: passthrough.v", '', holding(Number.NaN)),
  applied("'' | truncate: -1", ''),
  applied("'Hello World' | truncate: 8.9", 'Hello...'),
  applied("'aXbXc' | replace: 'X', '--'", 'a--b--c'),
  applied("'XX' | remove: 'X'", ''),
  applied("'😀😀😀😀😀' | truncate: 4", '😀...'),
  applied("'😀😀😀' | truncate: 3", '😀😀😀'),
  applied("'' | truncate: 2", ''),
  applied("'one two three four' | truncatewords: 2", 'one two...'),
  applied("'one two three four' | truncatewords: 2, '!'", 'one two!'),
  applied("'one two three four' | truncatewords: 4", 'one two three four'),
  applied("'one two three four' | truncatewords: 10", 'one two three four'),
  applied("'one two' | truncatewords: 0", 'one...'),
  applied("'one two' | truncatewords: -3", 'one...'),
  applied('passthrough.v | truncatewords: 3', 'one two three', holding('  one   two\n three ')),
  applied("'' | truncatewords: 2", ''),
  applied("'a b&c/d?é+' | url_encode", 'a%20b%26c%2Fd%3F%C3%A9%2B'),
  applied("'😀' | url_encode", '%F0%9F%98%80'),
  applied('passthrough.v | url_encode', "!*()'", holding("!*()'")),
  applied('passthrough.v | url_encode', '%EF%BF%BDa', holding('\ud83da')),
  applied("'' | url_encode", '')
]

// LIQUID.FILTER-3
const NUMBER_FILTERS: Applied[] = [
  applied('1 | plus: 2', '3'),
  applied('-1 | plus: -2', '-3'),
  applied('1.5 | plus: 1', '2.5'),
  applied('1 | minus: 3', '-2'),
  applied('-3 | times: 4', '-12'),
  applied('3 | times: 0', '0'),
  applied('1.5 | times: 2', '3'),
  applied('7 | divided_by: 2', '3'),
  applied('-7 | divided_by: 2', '-4'),
  applied('7 | divided_by: -2', '-4'),
  applied('-7 | divided_by: -2', '3'),
  applied('7.5 | divided_by: 2', '3.75'),
  applied('7 | divided_by: 2.5', '2.8'),
  applied("'7' | divided_by: '2'", '3'),
  nil('1 | divided_by: 0'),
  nil('0 | divided_by: 0'),
  nil("1 | divided_by: 'x'"),
  applied('7 | modulo: 3', '1'),
  applied('-7 | modulo: 3', '2'),
  applied('7 | modulo: -3', '-2'),
  applied('-7 | modulo: -3', '-1'),
  applied('7.5 | modulo: 2', '1.5'),
  nil('7 | modulo: 0'),
  applied('2.4 | round', '2'),
  applied('2.5 | round', '3'),
  applied('-2.4 | round', '-2'),
  applied('-2.5 | round', '-3'),
  applied('0.5 | round', '1'),
  applied('-0.5 | round', '-1'),
  applied('3.14159 | round: 2', '3.14'),
  applied('1.25 | round: 1', '1.3'),
  applied('-1.25 | round: 1', '-1.3'),
  applied('2 | round: 1', '2'),
  applied('1.005 | round: 2', '1.01'),
  applied('-1.005 | round: 2', '-1.01'),
  applied('15 | round: -1', '20'),
  applied('2.9 | floor', '2'),
  applied('-2.1 | floor', '-3'),
  applied('2.1 | ceil', '3'),
  applied('-2.9 | ceil', '-2'),
  applied('-5 | abs', '5'),
  applied('5 | abs', '5'),
  applied("'-3.5' | abs", '3.5'),
  applied('3 | at_least: 5', '5'),
  applied('7 | at_least: 5', '7'),
  applied('-3 | at_least: -5', '-3'),
  applied('3 | at_most: 5', '3'),
  applied('7 | at_most: 5', '5'),
  applied('-3 | at_most: -5', '-5')
]

const items = [{ k: 'a', n: 1 }, { k: 'b', n: 2 }, { k: 'a', n: 3 }]
const flagged = [{ on: true, n: 1 }, { on: false, n: 2 }, { on: 0, n: 3 }, { n: 4 }, { on: '', n: 5 }]
const unordered = [{ n: 2, t: 'b' }, { n: 1, t: 'a' }, { n: 2, t: 'c' }, { t: 'z' }]
const identified = [{ id: 2 }, { id: 1 }]
const shared = { a: 1 }
const INHERITED_KEYS = ['constructor', 'toString', '__proto__']

const EMPTY_LIST_CASES: Applied[] = [
  applied('passthrough.v | size', '0', holding([])),
  nil('passthrough.v | first', holding([])),
  nil('passthrough.v | last', holding([])),
  applied('passthrough.v | join', '', holding([])),
  applied('passthrough.v | reverse | size', '0', holding([])),
  applied('passthrough.v | uniq | size', '0', holding([])),
  applied('passthrough.v | sort | size', '0', holding([])),
  applied("passthrough.v | map: 'k' | size", '0', holding([])),
  applied("passthrough.v | where: 'k' | size", '0', holding([]))
]

// LIQUID.FILTER-4
const LIST_FILTERS: Applied[] = [
  ...EMPTY_LIST_CASES,
  applied('passthrough.v | size', '3', holding([1, 2, 3])),
  applied('passthrough.v | size', '2', holding('a😀')),
  applied('passthrough.v | size', '0', holding(null)),
  applied('passthrough.v | size', '0', holding(12345)),
  applied('passthrough.v | size', '0', holding({ a: 1 })),
  applied('passthrough.v | first', '1', holding([1, 2])),
  applied('passthrough.v | last', '2', holding([1, 2])),
  applied('passthrough.v | first', 'abc', holding('abc')),
  nil('passthrough.v | first', holding(null)),
  applied('passthrough.v | join', '1 2 3', holding([1, 2, 3])),
  applied("passthrough.v | join: ', '", '1, 2, 3', holding([1, 2, 3])),
  applied("passthrough.v | join: ''", '123', holding([1, 2, 3])),
  applied("passthrough.v | join: ','", ',a', holding([null, 'a'])),
  applied("passthrough.v | join: ','", '12,3', holding([[1, 2], 3])),
  list('passthrough.v | reverse', ['3', '2', '1'], holding([1, 2, 3])),
  list('passthrough.v | uniq', ['1', '1', '2', 'true', ''], holding([1, '1', 1, 2, '1', true, true, null, null])),
  applied('passthrough.v | uniq | size', '2', holding([shared, shared])),
  applied('passthrough.v | uniq | size', '5', holding([1, '1', 1, 2, '1', true, true, null, null])),
  list('passthrough.v | sort', ['1', '2', '3', 'a', 'b', 'true', '', ''], holding([3, 1, 'b', 2, 'a', true, null, { x: 1 }])),
  list('passthrough.v | sort', ['9', '10'], holding([10, 9])),
  list('passthrough.v | sort', ['1', '2', 'a', 'NaN'], holding([2, Number.NaN, 'a', 1])),
  list('passthrough.v | sort', ['10', '9', 'B', 'a', 'b'], holding(['b', 'B', 'a', '9', '10'])),
  list('passthrough.v | sort', ['2', '10', '9'], holding([10, '9', 2])),
  list('passthrough.v | sort', ['true', 'false'], holding([true, false])),
  list("passthrough.v | sort: 'n' | map: 't'", ['a', 'b', 'c', 'z'], holding(unordered)),
  list('passthrough.v | map: 0', ['2', '1'], holding([[2], [1]])),
  list('passthrough.v | sort: 0 | map: 0', ['1', '2'], holding([[2], [1]])),
  applied('passthrough.v | where: 0, 2 | size', '1', holding([[2], [1]])),
  list('passthrough.v | map: 0', [''], holding([{ 0: 'a' }])),
  list("passthrough.v | map: 'k'", ['a', 'b', 'a'], holding(items)),
  list("passthrough.v | map: 't'", ['a', '', 'c'], holding([{ t: 'a' }, {}, { t: 'c' }])),
  applied("passthrough.v | map: 't' | size", '3', holding([{ t: 'a' }, {}, null])),
  list("passthrough.v | where: 'k', 'a' | map: 'n'", ['1', '3'], holding(items)),
  list("passthrough.v | where: 'on' | map: 'n'", ['1', '3', '5'], holding(flagged)),
  applied("passthrough.v | where: 'n', '1' | size", '0', holding(items)),
  ...INHERITED_KEYS.flatMap(key => [
    list(`passthrough.v | map: '${key}'`, ['', ''], holding(identified)),
    list(`passthrough.v | sort: '${key}' | map: 'id'`, ['2', '1'], holding(identified)),
    applied(`passthrough.v | where: '${key}' | size`, '0', holding(identified))
  ])
]

const defaulted = (v: unknown, plain: string, allowing: string): Applied[] => [
  applied("passthrough.v | default: 'd'", plain, holding(v)),
  applied("passthrough.v | default: 'd', allow_false: true", allowing, holding(v)),
  applied("passthrough.v | default: 'd', allow_false: false", plain, holding(v))
]

// LIQUID.FILTER-5
const DEFAULTS: Applied[] = [
  ...defaulted(null, 'd', 'd'),
  ...defaulted(false, 'd', 'false'),
  ...defaulted('', 'd', 'd'),
  ...defaulted([], 'd', 'd'),
  ...defaulted(0, '0', '0'),
  ...defaulted('a', 'a', 'a'),
  ...defaulted(' ', ' ', ' '),
  ...defaulted(true, 'true', 'true'),
  ...defaulted([1], '1', '1'),
  applied("passthrough.v | default: 'd'", '', holding({})),
  applied('passthrough.absent | default: 5 | plus: 1', '6'),
  list('passthrough.absent | default: passthrough.v', ['1', '2'], holding([1, 2]))
]

interface Dated { name: string, input: string, format: string, passthrough?: Record<string, unknown>, shown: string }

const FULL = '%Y-%m-%d %H:%M:%S'

const dated = (input: string, format: string, shown: string, passthrough: Record<string, unknown> = {}): Dated =>
  ({ name: `${input} as ${format} ${JSON.stringify(passthrough)}`, input, format, passthrough, shown })

const moment = (input: string, shown: string): Dated => dated(`'${input}'`, FULL, shown)

const unchanged = (input: string): Dated => moment(input, input)

const directive = (format: string, shown: string, at: string = '2026-03-05T09:07:03'): Dated =>
  dated(`'${at}'`, format, shown)

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'
]

const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const MONTH_NAMES = MONTHS.map((month, index) =>
  directive('%B %b', `${month} ${month.slice(0, 3)}`, `2026-${String(index + 1).padStart(2, '0')}-10`))

const DAY_NAMES = WEEK.map((day, index) => directive('%A %a', `${day} ${day.slice(0, 3)}`, `2026-03-0${index + 1}`))

const NOW = new Date(Date.UTC(2026, 11, 25, 23, 30, 45))
const SECONDS = Date.UTC(2026, 11, 25, 20, 30, 45) / 1000

// LIQUID.FILTER-6
const DATES: Dated[] = [
  moment('2026-12-25', '2026-12-25 00:00:00'),
  moment('2026-12-25T20:30', '2026-12-25 20:30:00'),
  moment('2026-12-25T20:30:45', '2026-12-25 20:30:45'),
  moment('2026-12-25T20:30:45.999', '2026-12-25 20:30:45'),
  moment('2026-12-25T20:30Z', '2026-12-25 20:30:00'),
  moment('2026-12-25T20:30:45.5Z', '2026-12-25 20:30:45'),
  moment('2026-12-25T20:30+05:00', '2026-12-25 20:30:00'),
  moment('2026-12-31T23:30-08:00', '2026-12-31 23:30:00'),
  moment('2026-12-25T20:30+05', '2026-12-25 20:30:00'),
  moment('2026-12-25T20:30+0530', '2026-12-25 20:30:00'),
  moment('0099-03-01', '0099-03-01 00:00:00'),
  moment('2024-02-29', '2024-02-29 00:00:00'),
  dated('0', FULL, '1970-01-01 00:00:00'),
  dated('passthrough.at', FULL, '2026-12-25 20:30:45', { at: SECONDS }),
  { ...dated('passthrough.at', FULL, '2026-12-25 20:30:45', { at: new Date(SECONDS * 1000) }), name: 'a Date' },
  { ...dated('passthrough.at', FULL, '1970-01-01 00:00:00', { at: runInNewContext('new Date(0)') }), name: 'a Date of another window' },
  { ...dated('passthrough.at', FULL, '', { at: new Date(Number.NaN) }), name: 'an invalid Date' },
  dated("'now'", FULL, '2026-12-25 23:30:45'),
  dated("'today'", FULL, '2026-12-25 23:30:45'),
  dated('passthrough.at', FULL, '2026-12-25 23:30:45', { at: 'now' }),
  unchanged('2026-02-31'),
  unchanged('2025-02-29'),
  unchanged('2026-13-01'),
  unchanged('2026-00-10'),
  unchanged('2026-12-25T25:00'),
  unchanged('12/25/2026'),
  unchanged('yesterday'),
  unchanged(''),
  dated('true', FULL, 'true'),
  dated('passthrough.absent', FULL, ''),
  directive('%Y %y %m %d', '2026 26 03 05'),
  directive('[%e]', '[ 5]'),
  directive('%j', '064'),
  directive('%H %I %M %S %p', '09 09 07 03 AM'),
  directive('%A %a %B %b', 'Thursday Thu March Mar'),
  directive('100%%', '100%'),
  directive('%-Y %-y %-m %-d %-e %-j', '2026 26 3 5 5 64'),
  directive('%-H %-I %-M %-S', '9 9 7 3'),
  directive('%y %-y', '05 5', '2005-01-02'),
  directive('%-M:%-S:%-H', '0:0:0', '2026-03-05'),
  directive('%-d. %-m. %Y', '5. 3. 2026'),
  directive('%e|%-e', '25|25', '2026-12-25'),
  directive('%H %-H %I %-I %p', '00 0 12 12 AM', '2026-03-05T00:30'),
  directive('%H %I %p', '12 12 PM', '2026-03-05T12:30'),
  directive('%H %I %p', '23 11 PM', '2026-03-05T23:30'),
  directive('%j %-j %A', '001 1 Thursday', '2026-01-01'),
  directive('%j %A', '365 Thursday', '2026-12-31'),
  directive('%j %A', '366 Tuesday', '2024-12-31'),
  directive('', '', '2026-03-05'),
  ...MONTH_NAMES,
  ...DAY_NAMES
]

const ZONE_TEMPLATE = [
  "{{ 0 | date: '%Y-%m-%d %H:%M' }}",
  "{{ passthrough.at | date: '%Y-%m-%d %H:%M' }}",
  "{{ 'now' | date: '%Y-%m-%d %H:%M' }}",
  "{{ '2026-12-25' | date: '%Y-%m-%d %H:%M %j %A' }}",
  "{{ '2026-12-25T20:30+05:00' | date: '%Y-%m-%d %H:%M' }}"
].join('|')

const ZONE_EXPECTED =
  '1970-01-01 00:00|2026-12-25 20:30|2026-12-25 23:30|2026-12-25 00:00 359 Friday|2026-12-25 20:30'

const inZone = (zone: string, run: () => { text: string }): { offset: number, text: string } => {
  vi.stubEnv('TZ', zone)
  return { offset: new Date(0).getTimezoneOffset(), text: run().text }
}

describe('filters', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  it.each(KINDS)('LIQUID.FILTER-1: what a filter gets is made into its kind: $name', async (each) => {
    expect(await shownOf(each)).toBe(each.shown)
  })

  it('LIQUID.FILTER-1: an attribute without a value is nil as an argument', async () => {
    const body = "{{ 'abcdefghij' | truncate: 5, missing }}"

    const rendered = await render(body, { variables: [variable('missing', 'string')] })

    expect(rendered.text).toBe('abcde')
  })

  it.each(TEXT_FILTERS)('LIQUID.FILTER-2: $name', async (each) => {
    expect(await shownOf(each)).toBe(each.shown)
  })

  it.each(NUMBER_FILTERS)('LIQUID.FILTER-3: $name', async (each) => {
    expect(await shownOf(each)).toBe(each.shown)
  })

  it.each(LIST_FILTERS)('LIQUID.FILTER-4: $name', async (each) => {
    expect(await shownOf(each)).toBe(each.shown)
  })

  it.each(DEFAULTS)('LIQUID.FILTER-5: $name', async (each) => {
    expect(await shownOf(each)).toBe(each.shown)
  })

  it.each(DATES)('LIQUID.FILTER-6: $name', async ({ input, format, passthrough, shown }) => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })

    const rendered = await render(`{{ ${input} | date: '${format}' }}`, { passthrough })

    expect(rendered.text).toBe(shown)
  })

  it('LIQUID.FILTER-6: no time zone changes a date', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    const run = await prepare(ZONE_TEMPLATE, { variables: [variable('unused', 'string', '')], passthrough: { at: new Date(SECONDS * 1000) } })

    const east = inZone('Pacific/Kiritimati', run)
    const west = inZone('America/Adak', run)

    expect(east.offset).not.toBe(west.offset)
    expect(east.text).toBe(ZONE_EXPECTED)
    expect(west.text).toBe(ZONE_EXPECTED)
  })
})
