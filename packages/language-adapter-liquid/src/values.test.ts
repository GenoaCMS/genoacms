import { describe, it, expect } from 'vitest'
import { render, textOf } from './testing/render.js'
import { slot, string, variable } from './testing/shapes.js'

interface Shown { name: string, body: string, passthrough?: Record<string, unknown>, text: string }

const IF = '{% if passthrough.a %}A{% elsif passthrough.b %}B{% else %}C{% endif %}'
const UNLESS = '{% unless passthrough.a %}A{% elsif passthrough.b %}B{% else %}C{% endunless %}'
const CASE = '{% case passthrough.v %}\n  {% when 1 %}A{% when 2, 3 %}B{% when 4 or 5 %}C{% when 1 %}D{% else %}E{% endcase %}'

const cased = (value: unknown, text: string): Shown =>
  ({ name: `case of ${JSON.stringify(value)}`, body: CASE, passthrough: { v: value }, text })

const branch = (tag: string, body: string, a: boolean, b: boolean, text: string): Shown =>
  ({ name: `${tag} with ${String(a)} and ${String(b)}`, body, passthrough: { a, b }, text })

const TAGS: Shown[] = [
  branch('if', IF, true, false, 'A'),
  branch('if', IF, true, true, 'A'),
  branch('if', IF, false, true, 'B'),
  branch('if', IF, false, false, 'C'),
  branch('unless', UNLESS, false, false, 'A'),
  branch('unless', UNLESS, false, true, 'A'),
  branch('unless', UNLESS, true, true, 'B'),
  branch('unless', UNLESS, true, false, 'C'),
  cased(1, 'AD'),
  cased(2, 'B'),
  cased(3, 'B'),
  cased(4, 'C'),
  cased(5, 'C'),
  cased(9, 'E'),
  cased('1', 'E'),
  { name: 'case without an else that matches nothing', body: '[{% case 9 %}{% when 1 %}A{% endcase %}]', text: '[]' },
  { name: 'a when that assigns to the value', body: '{% assign v = 1 %}{% case v %}{% when 1 %}{% assign v = 2 %}a{% when 2 %}b{% when 1 %}c{% endcase %}{{ v }}', text: 'ac2' },
  { name: 'for', body: '{% for x in passthrough.list %}{{ x }}{% else %}none{% endfor %}', passthrough: { list: [1, 2] }, text: '12' },
  { name: 'for with its else', body: '{% for x in passthrough.list %}{{ x }}{% else %}none{% endfor %}', passthrough: { list: [] }, text: 'none' },
  { name: 'break', body: '{% for i in (1..4) %}{% if i == 3 %}{% break %}{% endif %}{{ i }}{% endfor %}', text: '12' },
  { name: 'continue', body: '{% for i in (1..4) %}{% if i == 3 %}{% continue %}{% endif %}{{ i }}{% endfor %}', text: '124' },
  { name: 'break in the inner loop', body: '{% for i in (1..2) %}{% for j in (1..3) %}{% if j == 2 %}{% break %}{% endif %}{{ i }}{{ j }};{% endfor %}{% endfor %}', text: '11;21;' },
  { name: 'assign with filters', body: "{% assign x = 'a' | append: 'b' | upcase %}{{ x }}", text: 'AB' },
  { name: 'capture', body: '{% capture c %}a{{ 1 }}{% if true %}b{% endif %}{% endcapture %}{{ c }}{{ c | upcase }}', text: 'a1bA1B' },
  { name: 'raw', body: '{% raw %}{{ a }} {% if %}{% endraw %}', text: '{{ a }} {% if %}' },
  { name: 'raw with markup', body: '<p>{% raw %}<b>x</b>{% endraw %}</p>', text: '<b>x</b>' },
  { name: 'comment, doc and #', body: 'a{% comment %}{{ nope }}{% endcomment %}b{% doc %}x{% enddoc %}c{% # note %}d', text: 'abcd' }
]

const ASSIGNED = [
  { name: 'before the assign ran in a loop', body: "{% for i in (1..2) %}{% if i == 2 %}{% assign x = 'b' %}{% endif %}[{{ x }}]{% endfor %}", text: '[][b]' },
  { name: 'after a branch not taken', body: "{% if false %}{% assign x = 'a' %}{% endif %}[{{ x }}]", text: '[]' },
  { name: 'it is nil', body: "{% if false %}{% assign x = 'a' %}{% endif %}{% if x == nil %}nil{% endif %}", text: 'nil' },
  { name: 'assigned again', body: "{% assign x = 'a' %}{% assign x = 'b' %}{{ x }}", text: 'b' },
  { name: 'outside the branch', body: "{% if true %}{% assign x = 'a' %}{% endif %}{{ x }}", text: 'a' },
  { name: 'outside the loop', body: '{% for i in (1..3) %}{% assign x = i %}{% endfor %}{{ x }}', text: '3' },
  { name: "an attribute's name", body: "{{ title }},{% assign title = 'new' %}{{ title }}", text: 'given,new' },
  { name: "an attribute's name in a branch not taken", body: "{% if false %}{% assign title = 'new' %}{% endif %}{{ title }}", text: 'given' },
  { name: 'an equal name hidden by a loop variable', body: "{% assign x = 'out' %}{% for x in (1..2) %}{{ x }}{% endfor %}{{ x }}", text: '12out' },
  { name: 'the loop variable assigned until the next turn', body: "{% assign x = 'out' %}{% for x in (1..3) %}{{ x }}{% if x == 1 %}{% assign x = 'a' %}{{ x }}{% endif %}{% endfor %}{{ x }}", text: '1a23out' }
]

class Inheriting { get computed (): string { return 'class' } }

const lookups = (): Record<string, unknown> => ({
  list: ['a', 'b', 'c'],
  none: [],
  text: 'a😀',
  number: 5,
  truth: true,
  key: 'name',
  object: { name: 'n', 'a b': 'spaced', zero: 0, run: () => 'ran', get computed () { return 'got' } },
  sized: { size: 'own' },
  shadowing: { constructor: 'mine', toString: 'own' },
  heir: Object.create({ name: 'inherited' }) as object,
  instance: new Inheriting()
})

const nothing = (expression: string) => ({ name: expression, expression, text: 'nil' })
const value = (expression: string, text: string) => ({ name: expression, expression, text })

const LOOKUPS = [
  value('passthrough.list[0]', 'a'),
  value('passthrough.list[2]', 'c'),
  value('passthrough.list[-1]', 'c'),
  value('passthrough.list[-3]', 'a'),
  nothing('passthrough.list[3]'),
  nothing('passthrough.list[-4]'),
  value('passthrough.list.size', '3'),
  value('passthrough.list["size"]', '3'),
  value('passthrough.list.first', 'a'),
  value('passthrough.list.last', 'c'),
  value('passthrough.none.size', '0'),
  nothing('passthrough.none.first'),
  nothing('passthrough.none.last'),
  nothing('passthrough.list.length'),
  nothing('passthrough.list.name'),
  value('passthrough.text.size', '2'),
  nothing('passthrough.text.first'),
  nothing('passthrough.text[0]'),
  nothing('passthrough.text.length'),
  value('passthrough.object.name', 'n'),
  value('passthrough.object["name"]', 'n'),
  value('passthrough.object[passthrough.key]', 'n'),
  value('passthrough.object["a b"]', 'spaced'),
  value('passthrough.object.zero', '0'),
  value('passthrough.object.computed', 'got'),
  value('passthrough.sized.size', 'own'),
  nothing('passthrough.object.size'),
  nothing('passthrough.object.absent'),
  nothing('passthrough.object.run'),
  nothing('passthrough.heir.name'),
  nothing('passthrough.instance.computed'),
  value('passthrough.shadowing.constructor', 'mine'),
  value('passthrough.shadowing.toString', 'own'),
  ...['constructor', '__proto__', 'toString', 'hasOwnProperty'].flatMap(member => [
    nothing(`passthrough.object.${member}`),
    nothing(`passthrough.list.${member}`),
    nothing(`passthrough.text.${member}`)
  ]),
  nothing('passthrough.number.toFixed'),
  nothing('passthrough.truth.valueOf'),
  nothing('passthrough.absent.deeper.more'),
  nothing('cards[0].nodeName'),
  nothing('cards.first.textContent')
]

const holding = (v: unknown): Record<string, unknown> => ({ v })

interface Condition { name: string, condition: string, passthrough: Record<string, unknown>, holds: boolean }

const truthy = (name: string, v: unknown, holds: boolean): Condition =>
  ({ name: `${name} as a condition`, condition: 'passthrough.v', passthrough: holding(v), holds })

const compared = (condition: string, holds: boolean, passthrough: Record<string, unknown> = {}): Condition =>
  ({ name: `${condition} ${JSON.stringify(passthrough)}`, condition, passthrough, holds })

const tested = (operand: 'empty' | 'blank', name: string, v: unknown, holds: boolean): Condition =>
  ({ name: `${name} == ${operand}`, condition: `passthrough.v == ${operand}`, passthrough: holding(v), holds })

const EMPTINESS: Array<[string, unknown, boolean, boolean]> = [
  ['an empty text', '', true, true],
  ['a space', ' ', false, true],
  ['white space', ' \n\t', false, true],
  ['a letter', 'a', false, false],
  ['an empty list', [], true, true],
  ['a list', [1], false, false],
  ['an empty object', {}, true, true],
  ['an object', { a: 1 }, false, false],
  ['0', 0, false, false],
  ['nil', null, false, true],
  ['false', false, false, true],
  ['true', true, false, false],
  ['a Date', new Date(0), false, false]
]

const CONDITIONS: Condition[] = [
  truthy('false', false, false),
  truthy('nil', null, false),
  truthy('an absent value', undefined, false),
  truthy('a function', () => true, false),
  truthy('true', true, true),
  truthy('0', 0, true),
  truthy('an empty text', '', true),
  truthy("'false'", 'false', true),
  truthy('an empty list', [], true),
  truthy('an empty object', {}, true),
  compared("'a' == 'a'", true),
  compared("'a' == 'b'", false),
  compared('1 == 1', true),
  compared('true == true', true),
  compared('passthrough.absent == nil', true),
  compared("'1' == 1", false),
  compared("1 == '1'", false),
  compared('false == nil', false),
  compared('0 == false', false),
  compared('passthrough.v == passthrough.v', false, holding([1])),
  compared('passthrough.v == passthrough.v', false, holding({})),
  compared("'1' != 1", true),
  compared('1 != 1', false),
  compared('1 < 2', true),
  compared('2 < 1', false),
  compared('2 <= 2', true),
  compared('3 >= 4', false),
  compared('4 > 3', true),
  compared("'a' < 'b'", true),
  compared("'B' < 'a'", true),
  compared("'z' < 'é'", true),
  compared("'10' < '9'", true),
  compared('passthrough.a < passthrough.b', true, { a: '\u{10000}', b: '\uffff' }),
  compared("1 < '2'", false),
  compared("'2' > 1", false),
  compared('passthrough.absent < 1', false),
  compared('passthrough.absent <= passthrough.absent', false),
  compared('true > false', false),
  compared("'hello' contains 'ell'", true),
  compared("'hello' contains 'xyz'", false),
  compared("'a1' contains 1", false),
  compared('passthrough.v contains 2', true, holding([1, 2])),
  compared("passthrough.v contains '2'", false, holding([1, 2])),
  compared('passthrough.v contains 3', false, holding([1, 2])),
  compared("passthrough.absent contains 'a'", false),
  compared('cards == empty', false),
  compared('none == empty', true),
  compared('none == blank', true),
  compared('cards.first == empty', false),
  compared('cards.first == blank', false),
  compared('empty == passthrough.v', true, holding('')),
  compared('passthrough.v != empty', true, holding('a')),
  compared('passthrough.v != blank', false, holding(' ')),
  ...EMPTINESS.map(([name, v, empty]) => tested('empty', name, v, empty)),
  ...EMPTINESS.map(([name, v, , blank]) => tested('blank', name, v, blank)),
  compared('false and false or true', false),
  compared('false and true or true', false),
  compared('true or false and false', true),
  compared('true and false or true', true)
]

const WHEN_EMPTINESS = "{% case passthrough.v %}{% when empty %}e{% when blank %}b{% else %}o{% endcase %}"

const CONDITION_CASES: Shown[] = [
  ...CONDITIONS.map(({ name, condition, passthrough, holds }) =>
    ({ name, body: `{% if ${condition} %}T{% else %}F{% endif %}`, passthrough, text: holds ? 'T' : 'F' })),
  { name: 'when empty and when blank for an empty text', body: WHEN_EMPTINESS, passthrough: holding(''), text: 'eb' },
  { name: 'when blank for a space', body: WHEN_EMPTINESS, passthrough: holding(' '), text: 'b' },
  { name: 'when empty and when blank for a letter', body: WHEN_EMPTINESS, passthrough: holding('a'), text: 'o' }
]

const looping = (items: string, argumentsText = ''): string =>
  `{% for x in ${items} ${argumentsText} %}{{ x }},{% else %}else{% endfor %}`

const overList = (name: string, v: unknown, text: string, argumentsText = ''): Shown =>
  ({ name, body: looping('passthrough.v', argumentsText), passthrough: holding(v), text })

const overRange = (range: string, text: string, argumentsText = '', passthrough: Record<string, unknown> = {}): Shown =>
  ({ name: `${range} ${argumentsText} ${JSON.stringify(passthrough)}`, body: looping(range, argumentsText), passthrough, text })

const sliced = (argumentsText: string, text: string): Shown =>
  overList(`a list with ${argumentsText}`, [1, 2, 3], text, argumentsText)

const LOOPS: Shown[] = [
  overList('a list', [1, 2, 3], '1,2,3,'),
  overList('an empty list', [], 'else'),
  overList('nil', null, 'else'),
  overList('a text', 'abc', 'else'),
  overList('a number', 3, 'else'),
  overList('true', true, 'else'),
  overList('an object', { a: 1 }, 'else'),
  overRange('(1..3)', '1,2,3,'),
  overRange('(2..2)', '2,'),
  overRange('(3..1)', 'else'),
  overRange('(-2..0)', '-2,-1,0,'),
  overRange('(passthrough.a..passthrough.b)', '2,3,', '', { a: 2, b: 3 }),
  overRange('(passthrough.a..passthrough.b)', '1,2,3,', '', { a: 1.9, b: 3.5 }),
  overRange('(passthrough.a..passthrough.b)', '-2,-1,0,', '', { a: -1.5, b: 0 }),
  overRange('(passthrough.a..passthrough.b)', '0,1,2,3,', '', { a: '2', b: 3 }),
  overRange('(passthrough.a..passthrough.b)', '0,1,', '', { a: null, b: 1 }),
  overRange('(1..passthrough.b)', 'else', '', { b: 'x' }),
  sliced('offset: 1', '2,3,'),
  sliced('limit: 2', '1,2,'),
  sliced('offset: 1 limit: 1', '2,'),
  sliced('limit: 1 offset: 1', '2,'),
  sliced('reversed', '3,2,1,'),
  sliced('reversed limit: 2', '2,1,'),
  sliced('reversed offset: 1', '3,2,'),
  sliced('offset: -1', '1,2,3,'),
  sliced('limit: -1', 'else'),
  sliced('limit: 0', 'else'),
  sliced('offset: 1.9', '2,3,'),
  sliced('limit: 2.9', '1,2,'),
  sliced('offset: 10', 'else'),
  sliced('limit: 10', '1,2,3,'),
  sliced('limit: nil', 'else'),
  sliced("limit: '2'", 'else'),
  sliced('offset: nil', '1,2,3,'),
  overRange('(1..5)', '4,5,', 'offset: 3'),
  overRange('(1..5)', '2,1,', 'reversed limit: 2'),
  overRange('(1..5)', '3,4,', 'offset: passthrough.o limit: passthrough.l', { o: 2, l: 2 })
]

const members = (items: string, member: string): string =>
  `{% for x in ${items} %}{{ forloop.${member} }};{% endfor %}`

const counted = (name: string, body: string, text: string): Shown => ({ name, body, text })

const TEN = '(1..10) offset: 2 limit: 3'

const FORLOOP: Shown[] = [
  counted('index', members('(1..3)', 'index'), '1;2;3;'),
  counted('index0', members('(1..3)', 'index0'), '0;1;2;'),
  counted('rindex', members('(1..3)', 'rindex'), '3;2;1;'),
  counted('rindex0', members('(1..3)', 'rindex0'), '2;1;0;'),
  counted('first', members('(1..3)', 'first'), 'true;false;false;'),
  counted('last', members('(1..3)', 'last'), 'false;false;true;'),
  counted('length', members('(1..3)', 'length'), '3;3;3;'),
  counted('the values after offset and limit', '{% for x in (1..10) offset: 2 limit: 3 %}{{ x }};{% endfor %}', '3;4;5;'),
  counted('index after offset and limit', members(TEN, 'index'), '1;2;3;'),
  counted('rindex after offset and limit', members(TEN, 'rindex'), '3;2;1;'),
  counted('length after offset and limit', members(TEN, 'length'), '3;3;3;'),
  counted('last after offset and limit', members(TEN, 'last'), 'false;false;true;'),
  counted('index of a reversed loop', '{% for x in (1..3) reversed %}{{ forloop.index }}{{ x }};{% endfor %}', '13;22;31;'),
  counted('parentloop', '{% for a in (1..2) %}{% for b in (1..2) %}{{ forloop.parentloop.index }}.{{ forloop.index }};{% endfor %}{% endfor %}', '1.1;1.2;2.1;2.2;'),
  counted('parentloop of the outer loop', '{% for a in (1..1) %}{% if forloop.parentloop == nil %}nil{% endif %}{% endfor %}', 'nil'),
  counted('parentloop twice', '{% for a in (1..2) %}{% for b in (1..1) %}{% for c in (1..1) %}{{ forloop.parentloop.parentloop.index }}{% endfor %}{% endfor %}{% endfor %}', '12'),
  counted('forloop after an inner loop', '{% for a in (1..2) %}{% for b in (1..1) %}{% endfor %}{{ forloop.index }}{% endfor %}', '12')
]

const UNCHANGING_TEMPLATE = `
{% assign l = passthrough.list %}[{{ l | sort | join }}][{{ l | reverse | join }}][{{ l | uniq | join }}]
{{ l | size }}{{ l | first }}{{ l | last }}{{ l | default: 'd' }}
{{ passthrough.docs | sort: 'n' | map: 'k' }}{{ passthrough.docs | where: 'k', 'a' | size }}{{ passthrough.docs | map: 'n' }}
{{ posts | sort: 'n' | map: 'k' }}{{ buttons | reverse }}{{ images | sort }}
{% assign t = passthrough.text %}{{ t | append: 'a' | prepend: 'b' | capitalize | downcase | upcase | strip }}
{{ t | replace: 'a', 'b' | remove: 'b' | slice: 1, 2 | split: '' | join }}{{ t | truncate: 2 | truncatewords: 1 | url_encode }}
{% assign m = passthrough.number %}{{ m | plus: 1 | minus: 1 | times: 2 | divided_by: 2 | modulo: 5 | round: 1 | floor | ceil | abs | at_least: 1 | at_most: 9 }}
{{ passthrough.moment | date: '%Y' }}{{ cards | reverse }}
`

const given = () => ({
  passthrough: {
    list: [3, 1, 2, 1],
    docs: [{ k: 'b', n: 2 }, { k: 'a', n: 1 }],
    text: ' a b ',
    number: 4,
    moment: new Date(Date.UTC(2026, 0, 1))
  },
  posts: [{ k: 'z', n: 9 }, { k: 'y', n: 8 }],
  buttons: ['/b', '/a'],
  images: ['/y.png', '/x.png']
})

const deepFreeze = <T>(value: T): T => {
  if (typeof value !== 'object' || value === null || value instanceof Date) return value
  Object.values(value).forEach(deepFreeze)
  return Object.freeze(value)
}

const renderedWith = async (values: ReturnType<typeof given>) => await render(UNCHANGING_TEMPLATE, {
  variables: [
    variable('posts', 'documentReference', values.posts),
    variable('buttons', 'link', values.buttons),
    variable('images', 'storageResource', values.images),
    slot('cards', 'one', 'two')
  ],
  passthrough: values.passthrough
})

describe('values', () => {
  it.each(TAGS)('LIQUID.TEMPLATE-1: each tag does what the table says: $name', async ({ body, passthrough, text }) => {
    expect(await textOf(body, passthrough)).toBe(text)
  })

  it.each(ASSIGNED)('LIQUID.TEMPLATE-3: an assigned name holds its value: $name', async ({ body, text }) => {
    const rendered = await render(body, { variables: [string('title', 'given')] })

    expect(rendered.text).toBe(text)
  })

  it.fails('LIQUID.VALUE-1: a template changes nothing it was given', async () => {
    for (const values of [given(), deepFreeze(given())]) {
      const rendered = await renderedWith(values)

      expect(rendered.text).toContain('[1 1 2 3][1 2 1 3][3 1 2]')
      expect(rendered.text).toContain('twoone')
      expect(values).toStrictEqual(given())
    }
  })

  it.each(LOOKUPS)('LIQUID.VALUE-2: a lookup gives what the table says: $name', async ({ expression, text }) => {
    const body = `{% if ${expression} == nil %}nil{% else %}{{ ${expression} }}{% endif %}`

    const rendered = await render(body, { variables: [slot('cards', 'child')], passthrough: lookups() })

    expect(rendered.text).toBe(text)
  })

  it.each(CONDITION_CASES)('LIQUID.VALUE-3: a condition is true when the table says so: $name', async ({ body, passthrough, text }) => {
    const rendered = await render(body, { variables: [slot('cards', 'child'), slot('none')], passthrough })

    expect(rendered.text).toBe(text)
  })

  it.each(LOOPS)('LIQUID.VALUE-4: a loop runs over what the statement says: $name', async ({ body, passthrough, text }) => {
    expect(await textOf(body, passthrough)).toBe(text)
  })

  it.each(FORLOOP)('LIQUID.VALUE-4: forloop counts what is left: $name', async ({ body, text }) => {
    expect(await textOf(body)).toBe(text)
  })
})
