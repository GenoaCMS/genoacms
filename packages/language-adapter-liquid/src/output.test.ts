import { describe, it, expect } from 'vitest'
import { inertDocument, render, type Rendered } from './testing/render.js'
import { markdown, slot, string, variable } from './testing/shapes.js'

const TEXT_NODE = 3

const rootElement = (rendered: Rendered): Element => rendered.holder.firstElementChild as Element

const attributesOf = (element: Element): Record<string, string> =>
  Object.fromEntries([...element.attributes].map(attribute => [attribute.name, attribute.value]))

const nodesOf = (parent: Node): Array<[number, string | null]> =>
  [...parent.childNodes].map(node => [node.nodeType, node.textContent])

const oneText = (value: unknown, text: string, name: string) => ({ name, value, text })

const TEXTS = [
  oneText('hello', 'hello', 'a text'),
  oneText('<b>bold</b> &amp;', '<b>bold</b> &amp;', 'a text with markup'),
  oneText(1.5, '1.5', 'a number'),
  oneText(0, '0', 'zero'),
  oneText(1e21, '1e+21', 'a large number'),
  oneText(0.1 + 0.2, '0.30000000000000004', 'a number with a long fraction'),
  oneText(Number.NaN, 'NaN', 'not a number'),
  oneText(true, 'true', 'true'),
  oneText(false, 'false', 'false')
]

const NOTHING = [
  { name: 'nil', value: null },
  { name: 'an absent value', value: undefined },
  { name: 'an object', value: { a: 1, toString: () => 'x' } },
  { name: 'a function', value: () => 'x' },
  { name: 'an empty list', value: [] },
  { name: 'a list of nothing', value: [null, {}, () => 'x', []] }
]

const EVERY_KIND_IN_LISTS = [[1, [2, 'a', ['<i>']]], [], null, {}, true]

const PLACED_CHILDREN = [
  { name: 'all children in order', body: '<div>{{ cards }}</div>', html: '<div><b>one</b><b>two</b></div>' },
  { name: 'each child wrapped', body: '<ul>{% for card in cards %}<li>{{ card }}</li>{% endfor %}</ul>', html: '<ul><li><b>one</b></li><li><b>two</b></li></ul>' },
  { name: 'one child by its index', body: '<div>{{ cards[1] }}</div>', html: '<div><b>two</b></div>' },
  { name: 'the first child', body: '<div>{{ cards.first }}</div>', html: '<div><b>one</b></div>' },
  { name: 'the last child by a filter', body: '<div>{{ cards | last }}</div>', html: '<div><b>two</b></div>' },
  { name: 'the children reversed', body: '<div>{{ cards | reverse }}</div>', html: '<div><b>two</b><b>one</b></div>' },
  { name: 'the number of children', body: '<div>{{ cards | size }}</div>', html: '<div>2</div>' }
]

const INTRO = '<p>Hi <em>there</em></p>'

const PLAIN = '<div>Hi there</div>'

const FORMATTED = [
  { name: 'alone', body: '<div>{{ intro }}</div>', html: `<div>${INTRO}</div>` },
  { name: 'in a loop', body: '<div>{% for i in (1..1) %}{{ intro }}{% endfor %}</div>', html: `<div>${INTRO}</div>` },
  { name: 'after a condition on it', body: '<div>{% if intro %}{{ intro }}{% endif %}</div>', html: `<div>${INTRO}</div>` },
  { name: 'with a filter', body: '<div>{{ intro | upcase }}</div>', html: '<div>HI THERE</div>' },
  { name: 'an excerpt', body: '<div>{{ intro | truncate: 5 }}</div>', html: '<div>Hi...</div>' },
  { name: 'in an attribute', body: '<p title="{{ intro }}"></p>', html: '<p title="Hi there"></p>' },
  { name: 'in a condition', body: "<div>{% if intro == 'Hi there' %}yes{% endif %}</div>", html: '<div>yes</div>' },
  { name: 'through assign', body: '<div>{% assign copy = intro %}{{ copy }}</div>', html: PLAIN },
  { name: 'in capture', body: '<div>{% capture copy %}{{ intro }}{% endcapture %}{{ copy }}</div>', html: PLAIN },
  { name: 'with its name assigned elsewhere', body: "<div>{{ intro }}</div>{% if false %}{% assign intro = 'x' %}{% endif %}", html: PLAIN },
  { name: 'with its name captured elsewhere', body: '<div>{{ intro }}</div>{% if false %}{% capture intro %}x{% endcapture %}{% endif %}', html: PLAIN },
  { name: 'with its name as a loop variable elsewhere', body: '<div>{{ intro }}</div>{% for intro in (1..1) %}{% endfor %}', html: PLAIN }
]

const around = (inside: string): string => `<p>before${inside}after</p>`

const REFUSED_IN_TEXT = [
  { name: 'script', value: around('<script>inside</script>') },
  { name: 'SCRIPT', value: around('<SCRIPT>inside</SCRIPT>') },
  { name: 'iframe', value: around('<iframe>inside</iframe>') },
  { name: 'object', value: around('<object>inside</object>') },
  { name: 'style', value: around('<style>inside</style>') },
  { name: 'template', value: around('<template>inside</template>') },
  { name: 'embed', value: around('<embed>') },
  { name: 'link', value: around('<link href="/x.css">') },
  { name: 'base', value: around('<base href="/x/">') },
  { name: 'meta', value: around('<meta charset="utf-8">') },
  { name: 'frame', value: around('<frame>') },
  { name: 'frameset', value: around('<frameset>') },
  { name: 'nested in a list', value: '<ul><li><script>inside</script>before<span><iframe>inside</iframe></span>after</li></ul>' },
  { name: 'nested in each other', value: around('<object><p>inside<iframe></iframe></p></object>') },
  { name: 'style in an svg', value: around('<svg><style>inside</style><circle></circle></svg>') }
]

const REFUSED_SELECTOR = 'script, iframe, object, embed, link, base, meta, frame, frameset, style, template'

const inline = ['a', 'b', 'code', 'del', 'em', 'i', 's', 'span', 'strong', 'sub', 'sup']

const PLAIN_TEXTS = [
  { name: 'two paragraphs', value: '<p>One</p><p>Two</p>', text: 'One Two' },
  ...inline.map(tag => ({ name: `words joined by ${tag}`, value: `<p><${tag}>a</${tag}>b</p>`, text: 'ab' })),
  { name: 'another element inside a word', value: '<p><u>a</u>b</p>', text: 'a b' },
  { name: 'a list', value: '<ul><li>one</li><li>two</li></ul>', text: 'one two' },
  { name: 'br', value: '<p>a<br>b</p>', text: 'a b' },
  { name: 'a heading before a text', value: '<h1>T</h1>text', text: 'T text' },
  { name: 'white space', value: '<p>  a \n\t b  </p>\n<p> c </p>\n', text: 'a b c' },
  { name: 'character references', value: '<p>a &amp; &lt;b&gt;</p>', text: 'a & <b>' },
  { name: 'a refused element', value: '<p>a</p><script>x</script><p>b</p>', text: 'a b' },
  { name: 'nothing', value: '', text: '' }
]

interface Attributed { name: string, body: string, passthrough?: Record<string, unknown>, attributes: Record<string, string> }

const attributed = (name: string, body: string, attributes: Record<string, string>, passthrough: Record<string, unknown> = {}): Attributed =>
  ({ name, body, attributes, passthrough })

const INPUT = '<input value="{{ passthrough.name }}" {% if passthrough.off %}disabled{% endif %}>'
const CASED = '<p {% case passthrough.k %}{% when 1 %}title="one"{% else %}lang="en"{% endcase %}></p>'
const VALUED = '<p class="a{% if passthrough.on %} b{% endif %}"></p>'
const UNLESSED = '<p class="a{% unless passthrough.on %} b{% endunless %}" {% unless passthrough.on %}hidden{% endunless %}></p>'
const CASED_VALUE = '<p class="{% case passthrough.k %}{% when 1 %}one{% else %}other{% endcase %}"></p>'

const ATTRIBUTES: Attributed[] = [
  attributed('text and outputs', '<p title="a {{ passthrough.x }} b {{ 1 }}{{ true }}"></p>', { title: 'a X b 1true' }, { x: 'X' }),
  attributed('markup from a value', '<p title="{{ passthrough.x }}"></p>', { title: '"><b>' }, { x: '"><b>' }),
  attributed('a value with a character reference', '<p title="{{ passthrough.x }}"></p>', { title: '&amp;' }, { x: '&amp;' }),
  attributed('if in a value, taken', VALUED, { class: 'a b' }, { on: true }),
  attributed('if in a value, not taken', VALUED, { class: 'a' }, { on: false }),
  attributed('unless in a value and around', UNLESSED, { class: 'a b', hidden: '' }, { on: false }),
  attributed('case in a value', CASED_VALUE, { class: 'one' }, { k: 1 }),
  attributed('for in a value', '<p data-n="{% for i in (1..3) %}{{ i }};{% endfor %}"></p>', { 'data-n': '1;2;3;' }),
  attributed('if around an attribute, taken', INPUT, { value: 'n', disabled: '' }, { name: 'n', off: true }),
  attributed('if around an attribute, not taken', INPUT, { value: 'n' }, { name: 'n', off: false }),
  attributed('case around attributes', CASED, { title: 'one' }, { k: 1 }),
  attributed('the else of a case around attributes', CASED, { lang: 'en' }, { k: 2 }),
  attributed('no value', '<input disabled>', { disabled: '' }),
  attributed('a name twice', '<p title="a" title="b"></p>', { title: 'b' }),
  attributed('a name set again around', '<p title="a" {% if true %}TITLE="b"{% endif %}></p>', { title: 'b' }),
  attributed('names in capitals', '<P DATA-Foo="X" Title="Y"></P>', { 'data-foo': 'X', title: 'Y' }),
  attributed('character references written', '<p title="say &quot;hi&quot; &amp; &#65;"></p>', { title: 'say "hi" & A' }),
  attributed('a list', '<p title="{{ passthrough.list }}"></p>', { title: 'abc1' }, { list: ['a', 'b', ['c', 1], null, {}] }),
  attributed('nothing', '<p title="{{ passthrough.absent }}{{ passthrough.object }}"></p>', { title: '' }, { object: {} })
]

const ADDRESS_ATTRIBUTES = [
  { element: 'a', attribute: 'href' },
  { element: 'img', attribute: 'src' },
  { element: 'form', attribute: 'action' },
  { element: 'button', attribute: 'formaction' }
]

const UNSAFE_VALUES = [
  { name: 'javascript', value: 'javascript:a()' },
  { name: 'capitals', value: 'JaVaScRiPt:a()' },
  { name: 'tabs', value: 'java\tscript\t:a()' },
  { name: 'line breaks', value: 'java\r\nscript:a()' },
  { name: 'a space before', value: '  javascript:a()' },
  { name: 'U+0000', value: '\u0000javascript:a()' },
  { name: 'U+0001', value: 'java\u0001script:a()' },
  { name: 'U+007F', value: 'javascript\u007f:a()' },
  { name: 'U+009F', value: 'java\u009fscript:a()' },
  { name: 'U+00A0', value: 'java\u00a0script:a()' },
  { name: 'vbscript', value: 'VB\tScript:a()' }
]

const addressBody = (element: string, attribute: string, address: string): string =>
  element === 'img'
    ? `<${element} ${attribute}="${address}" title="kept">`
    : `<${element} ${attribute}="${address}" title="kept">inside</${element}>`

const UNSAFE_ADDRESSES = [
  ...ADDRESS_ATTRIBUTES.flatMap(({ element, attribute }) => UNSAFE_VALUES.map(({ name, value }) => ({
    name: `${attribute} with ${name}`,
    body: addressBody(element, attribute, '{{ passthrough.a }}'),
    passthrough: { a: value }
  }))),
  { name: 'a value in two outputs', body: addressBody('a', 'href', '{{ passthrough.a }}{{ passthrough.b }}'), passthrough: { a: 'javas', b: 'cript:a()' } },
  { name: 'a value after written text', body: addressBody('a', 'href', 'java{{ passthrough.a }}'), passthrough: { a: 'script:a()' } },
  { name: 'the attribute in capitals', body: addressBody('a', 'HREF', '{{ passthrough.a }}'), passthrough: { a: 'javascript:a()' } }
]

const SAFE_ADDRESS = 'https://example.com/?next=javascript:a()'

describe('output', () => {
  it.each(TEXTS)('LIQUID.OUTPUT-1: a value is put between elements as the table says: $name', async ({ value, text }) => {
    const rendered = await render('<div>{{ passthrough.v }}</div>', { passthrough: { v: value } })

    expect(nodesOf(rootElement(rendered))).toStrictEqual([[TEXT_NODE, text]])
  })

  it.each(NOTHING)('LIQUID.OUTPUT-1: a value is put between elements as the table says: $name', async ({ value }) => {
    const rendered = await render('<div>{{ passthrough.v }}</div>', { passthrough: { v: value } })

    expect((rendered.node as Element).nodeName).toBe('DIV')
    expect(rootElement(rendered).textContent).toBe('')
    expect(rootElement(rendered).childElementCount).toBe(0)
  })

  it('LIQUID.OUTPUT-1: a value is put between elements as the table says: lists in lists', async () => {
    const rendered = await render('<div>{{ passthrough.v }}</div>', { passthrough: { v: EVERY_KIND_IN_LISTS } })

    expect(rendered.text).toBe('12a<i>true')
    expect(rootElement(rendered).childElementCount).toBe(0)
  })

  it.each(PLACED_CHILDREN)('LIQUID.OUTPUT-1: a value is put between elements as the table says: $name', async ({ body, html }) => {
    const rendered = await render(body, { variables: [slot('cards', 'one', 'two')] })

    expect(rendered.html).toBe(html)
  })

  it('LIQUID.OUTPUT-1: a value is put between elements as the table says: a child is itself, not a copy', async () => {
    const rendered = await render('<div>{{ cards }}</div>', { variables: [slot('cards', 'one')] })

    expect((rendered.node as Element).firstChild).toBe(rendered.children.cards[0])
  })

  it('LIQUID.OUTPUT-1: a child of several nodes moves whole when it is placed twice', async () => {
    const child = inertDocument().createDocumentFragment()
    child.append('one', 'two')

    const rendered = await render('<div><i>{{ cards }}</i><b>{{ cards }}</b></div>', { variables: [variable('cards', 'components', [child])] })

    expect(rendered.html).toBe('<div><i></i><b>onetwo</b></div>')
  })

  it('LIQUID.OUTPUT-1: a child placed twice stands in the later place', async () => {
    const rendered = await render('<div><p>{{ cards }}</p><i>{{ cards }}</i></div>', { variables: [slot('cards', 'one')] })

    expect(rendered.html).toBe('<div><p></p><i><b>one</b></i></div>')
    expect((rendered.node as Element).querySelector('i')?.firstChild).toBe(rendered.children.cards[0])
  })

  it.each(FORMATTED)('LIQUID.OUTPUT-2: a markdown attribute is built as HTML only where the statement says: $name', async ({ body, html }) => {
    const rendered = await render(body, { variables: [markdown('intro', INTRO)] })

    expect(rendered.html).toBe(html)
  })

  it('LIQUID.OUTPUT-2: a markdown attribute is built as HTML only where the statement says: another attribute type', async () => {
    const rendered = await render('<div>{{ title }}</div>', { variables: [string('title', INTRO)] })

    expect(rendered.text).toBe(INTRO)
    expect(rootElement(rendered).childElementCount).toBe(0)
  })

  it.each(REFUSED_IN_TEXT)('LIQUID.OUTPUT-2: refused elements are left out of formatted text: $name', async ({ value }) => {
    const rendered = await render('<div>{{ intro }}</div>', { variables: [markdown('intro', value)] })

    expect(rendered.holder.querySelector(REFUSED_SELECTOR)).toBeNull()
    expect(rendered.text).toBe('beforeafter')
  })

  it.each(PLAIN_TEXTS)('LIQUID.OUTPUT-2: the plain text separates blocks and joins words: $name', async ({ value, text }) => {
    const rendered = await render('<p title="{{ intro }}"></p>', { variables: [markdown('intro', value)] })

    expect(attributesOf(rootElement(rendered))).toStrictEqual({ title: text })
  })

  it.each(ATTRIBUTES)('LIQUID.OUTPUT-3: an attribute gets its text: $name', async ({ body, passthrough, attributes }) => {
    const rendered = await render(body, { passthrough })

    expect(attributesOf(rootElement(rendered))).toStrictEqual(attributes)
  })

  it.each(UNSAFE_ADDRESSES)('LIQUID.OUTPUT-4: an address from a value that runs a script leaves the attribute out: $name', async ({ body, passthrough }) => {
    const rendered = await render(body, { passthrough })

    const element = rootElement(rendered)
    expect(attributesOf(element)).toStrictEqual({ title: 'kept' })
    expect(element.textContent).toBe(element.nodeName === 'IMG' ? '' : 'inside')
  })

  it.each(ADDRESS_ATTRIBUTES)('LIQUID.OUTPUT-4: an address from a value that runs a script leaves the attribute out: not a safe one in $attribute', async ({ element, attribute }) => {
    const rendered = await render(addressBody(element, attribute, '{{ passthrough.a }}'), { passthrough: { a: SAFE_ADDRESS } })

    expect(attributesOf(rootElement(rendered))).toStrictEqual({ [attribute]: SAFE_ADDRESS, title: 'kept' })
  })

  it('LIQUID.OUTPUT-4: a value is not decoded', async () => {
    const rendered = await render('<a href="{{ passthrough.a }}">x</a>', { passthrough: { a: '&#106;avascript:x' } })

    expect(attributesOf(rootElement(rendered))).toStrictEqual({ href: '&#106;avascript:x' })
  })
})
