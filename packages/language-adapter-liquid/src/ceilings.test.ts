import { describe, it, expect } from 'vitest'
import type { GuardFamily } from '@genoacms/internal/guards'
import { prepare, render, thrownBy, type Given } from './testing/render.js'
import { markdown } from './testing/shapes.js'

interface Spending { name: string, body: string, guard: GuardFamily, limit: number, given?: Given, html: string }

const three = (): Given => ({ passthrough: { three: [1, 2, 3] } })
const word = (): Given => ({ passthrough: { word: 'abcde' } })
const deep = (): Given => ({ passthrough: { wide: [['a'], ['b'], ['c']], deep: [[['x']]] } })

// LIQUID.ADAPTER-5
const SPENDING: Spending[] = [
  { name: 'fuel for each turn of a range', body: '{% for i in (1..5) %}{% endfor %}', guard: 'fuel', limit: 5, html: '' },
  { name: 'fuel for each turn over a list', body: '{% for x in passthrough.three %}{% endfor %}', guard: 'fuel', limit: 3, given: three(), html: '' },
  { name: 'fuel for each item an output reads', body: '{{ passthrough.three }}', guard: 'fuel', limit: 3, given: three(), html: '123' },
  { name: 'fuel for each item a filter reads', body: '{% assign a = passthrough.three | reverse %}', guard: 'fuel', limit: 3, given: three(), html: '' },
  { name: 'fuel for each item a comparison reads', body: '{% if passthrough.three contains 9 %}{% else %}no{% endif %}', guard: 'fuel', limit: 3, given: three(), html: 'no' },
  { name: 'fuel for sorting 4 items', body: '{% assign a = passthrough.list | sort %}', guard: 'fuel', limit: 12, given: { passthrough: { list: [4, 3, 2, 1] } }, html: '' },
  { name: 'fuel for sorting 5 items', body: '{% assign a = passthrough.list | sort %}', guard: 'fuel', limit: 15, given: { passthrough: { list: [5, 4, 3, 2, 1] } }, html: '' },
  { name: 'allocation for each element', body: '<p></p><p></p><p></p>', guard: 'allocation', limit: 3, html: '<p></p><p></p><p></p>' },
  { name: 'allocation for each item of a list a filter makes', body: '{% assign a = passthrough.three | reverse %}', guard: 'allocation', limit: 3, given: three(), html: '' },
  { name: 'allocation for a written text', body: 'abcde', guard: 'allocation', limit: 5, html: 'abcde' },
  { name: 'allocation for a text of a value', body: '{{ passthrough.word }}', guard: 'allocation', limit: 5, given: word(), html: 'abcde' },
  { name: 'allocation for a text a filter makes', body: '{% assign a = passthrough.word | upcase %}', guard: 'allocation', limit: 5, given: word(), html: '' },
  { name: 'allocation for the text of a list that a filter gets', body: "{% assign a = 'x' | replace: passthrough.three, 'y' %}", guard: 'allocation', limit: 4, given: three(), html: '' },
  { name: 'allocation for the text of a list between items', body: '{% assign a = passthrough.none | join: passthrough.three %}', guard: 'allocation', limit: 3, given: { passthrough: { none: [], three: [1, 2, 3] } }, html: '' },
  { name: 'allocation for a text that grows in capitals', body: '{% assign a = passthrough.word | upcase %}', guard: 'allocation', limit: 6, given: { passthrough: { word: '\ufb03\ufb03' } }, html: '' },
  { name: 'allocation for join, a list in the list included', body: "{% assign a = passthrough.nested | join: ',' %}", guard: 'allocation', limit: 4, given: { passthrough: { nested: [['a', 'b'], 'c'] } }, html: '' },
  { name: 'allocation for split', body: "{% assign a = 'a,bc' | split: ',' %}", guard: 'allocation', limit: 5, html: '' },
  { name: 'allocation for truncatewords', body: "{% assign a = 'one two three' | truncatewords: 2 %}", guard: 'allocation', limit: 10, html: '' },
  { name: 'allocation for url_encode', body: "{% assign a = 'a b' | url_encode %}", guard: 'allocation', limit: 5, html: '' },
  { name: 'allocation for slice', body: "{% assign a = 'abcde' | slice: 1, 3 %}", guard: 'allocation', limit: 3, html: '' },
  { name: 'allocation for strip', body: "{% assign a = ' ab ' | strip %}", guard: 'allocation', limit: 2, html: '' },
  { name: 'allocation for date', body: "{% assign a = 0 | date: '%Y-%m' %}", guard: 'allocation', limit: 7, html: '' },
  { name: 'allocation for map', body: "{% assign a = passthrough.three | map: 'x' %}", guard: 'allocation', limit: 3, given: three(), html: '' },
  { name: 'allocation for uniq', body: '{% assign a = passthrough.twice | uniq %}', guard: 'allocation', limit: 2, given: { passthrough: { twice: [1, 1, 2] } }, html: '' },
  { name: 'fuel for uniq', body: '{% assign a = passthrough.three | uniq %}', guard: 'fuel', limit: 3, given: three(), html: '' },
  { name: 'fuel for where', body: "{% assign a = passthrough.three | where: 'x' %}", guard: 'fuel', limit: 3, given: three(), html: '' },
  { name: 'fuel for first', body: '{% assign a = passthrough.three | first %}{% assign a = passthrough.three | first %}', guard: 'fuel', limit: 2, given: three(), html: '' },
  { name: 'fuel for last', body: '{% assign a = passthrough.three | last %}{% assign a = passthrough.three | last %}', guard: 'fuel', limit: 2, given: three(), html: '' },
  { name: 'allocation for a text capture makes', body: '{% capture c %}abcde{% endcapture %}', guard: 'allocation', limit: 5, html: '' },
  { name: 'allocation for an element and its attribute', body: '<p title="abcde"></p>', guard: 'allocation', limit: 6, html: '<p title="abcde"></p>' },
  { name: 'allocation for an attribute of a value', body: '<p title="{{ passthrough.word }}"></p>', guard: 'allocation', limit: 6, given: word(), html: '<p title="abcde"></p>' },
  { name: 'allocation for the HTML of a formatted text', body: '{{ intro }}', guard: 'allocation', limit: 9, given: { variables: [markdown('intro', 'a &amp; b')] }, html: 'a &amp; b' },
  { name: 'depth for each list in a list an output goes into', body: '{{ passthrough.wide }}{{ passthrough.deep }}', guard: 'depth', limit: 2, given: deep(), html: 'abcx' },
  { name: 'depth for each list in a list a filter goes into', body: "{% assign a = passthrough.deep | join: '' %}{{ a }}", guard: 'depth', limit: 2, given: deep(), html: 'x' }
]

const holdingItself = (): unknown[] => {
  const list: unknown[] = []
  list.push(list)
  return list
}

const HOLDING_ITSELF = [
  { name: 'in an output', body: '{{ passthrough.loop }}' },
  { name: 'in join', body: '{{ passthrough.loop | join }}' },
  { name: 'in append', body: "{{ passthrough.loop | append: 'x' }}" }
]

const TOO_MUCH: Array<{ name: string, body: string, guard: GuardFamily, passthrough: () => Record<string, unknown> }> = [
  { name: 'append of itself in 100 turns', body: "{% assign s = 'x' %}{% for i in (1..100) %}{% assign s = s | append: s %}{% endfor %}", guard: 'allocation', passthrough: () => ({}) },
  { name: 'replace of 10 000 letters by 10 000 each', body: "{{ passthrough.long | replace: 'a', passthrough.long }}", guard: 'allocation', passthrough: () => ({ long: 'a'.repeat(10_000) }) },
  { name: 'sort of 100 000 items', body: '{% assign a = passthrough.list | sort %}', guard: 'fuel', passthrough: () => ({ list: Array.from({ length: 100_000 }, (_, index) => 100_000 - index) }) },
  { name: '(1..1000000000)', body: '{% for i in (1..1000000000) %}{% endfor %}', guard: 'fuel', passthrough: () => ({}) }
]

const LONG_RANGES = [
  { name: 'with break', body: '{% for i in (1..1000000000) %}{{ i }}{% break %}{% endfor %}' },
  { name: 'with limit: 1', body: '{% for i in (1..1000000000) limit: 1 %}{{ i }}{% endfor %}' }
]

const exhausted = (guard: GuardFamily, limit: number) => ({ name: 'GuardExhausted', guard, limit })

const timed = (action: () => unknown): { thrown: unknown, milliseconds: number } => {
  const started = performance.now()
  const thrown = thrownBy(action)
  return { thrown, milliseconds: performance.now() - started }
}

describe('the ceilings', () => {
  it.each(SPENDING)('LIQUID.ADAPTER-5: what a ceiling allows is rendered, and one more is not: $name', async ({ body, guard, limit, given, html }) => {
    const allowed = await render(body, { ...given, ceilings: { [guard]: limit } })
    const refused = await prepare(body, { ...given, ceilings: { [guard]: limit - 1 } })

    expect(allowed.html).toBe(html)
    expect(thrownBy(refused)).toMatchObject(exhausted(guard, limit - 1))
  })

  it.each(HOLDING_ITSELF)('LIQUID.ADAPTER-5: a list that holds itself ends with an error: $name', async ({ body }) => {
    const run = await prepare(body, { passthrough: { loop: holdingItself() } })

    expect(thrownBy(run)).toMatchObject({ name: 'GuardExhausted', guard: 'depth' })
  })

  it('LIQUID.ADAPTER-5: each call has its own ceilings', async () => {
    const run = await prepare('{% for i in (1..5) %}{{ i }}{% endfor %}', { ceilings: { fuel: 5, allocation: 5 } })

    expect(run().text).toBe('12345')
    expect(run().text).toBe('12345')
  })

  it.each(TOO_MUCH)('LIQUID.ADAPTER-5: what is too much is never made: $name', async ({ body, guard, passthrough }) => {
    const run = await prepare(body, { passthrough: passthrough() })

    const { thrown, milliseconds } = timed(run)

    expect(thrown).toMatchObject({ name: 'GuardExhausted', guard })
    expect(milliseconds).toBeLessThan(1000)
  })

  it.each(LONG_RANGES)('LIQUID.ADAPTER-5, LIQUID.VALUE-4: a long range costs only the turns it runs: $name', async ({ body }) => {
    const rendered = await render(body, { ceilings: { fuel: 1 } })

    expect(rendered.text).toBe('1')
  })
})
