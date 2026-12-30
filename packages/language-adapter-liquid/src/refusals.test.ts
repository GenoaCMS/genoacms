import { describe, it, expect } from 'vitest'
import type { Diagnostic } from '@genoacms/internal/languageAdapter'
import { compile, diagnosticsOf, rulesOf } from './testing/analyze.js'
import { boolean, markdown, slot, string, variable } from './testing/shapes.js'

const VARIABLES = [
  string('title'),
  markdown('intro'),
  boolean('flag'),
  slot('cards'),
  variable('posts', 'documentReference')
]

const analyzed = async (body: string): Promise<Diagnostic[]> => await diagnosticsOf(body, VARIABLES)

const expectRules = async (body: string, rules: string[]): Promise<Diagnostic[]> => {
  const diagnostics = await analyzed(body)

  expect(rulesOf(diagnostics)).toStrictEqual(rules)
  expect(diagnostics.filter(diagnostic => diagnostic.severity !== 'fatal')).toStrictEqual([])
  return diagnostics
}

const expectAccepted = async (body: string): Promise<void> => {
  expect(await analyzed(body)).toStrictEqual([])
  expect(rulesOf(await analyzed(`${body}{{ nowhere }}`))).toStrictEqual(['unknown-variable'])
}

const unknownVariable = (name: string): string => `There is no variable "${name}" here.`
const reservedVariable = (name: string): string => `"${name}" is reserved and cannot be assigned.`
const unsupportedTag = (name: string): string => `The tag "${name}" is not supported.`
const unsupportedElement = (name: string): string => `A template cannot build <${name}>.`
const refusedAttribute = (name: string): string => `The attribute "${name}" is not allowed in a template.`
const scriptUrl = (name: string): string => `The attribute "${name}" may not hold a script address.`
const misplacedChild = (name: string): string => `"${name}" holds child components, which can stand only between elements.`
const filterArguments = (name: string): string => `The filter "${name}" does not take these arguments.`
const dateFormat = (format: string): string => `The date format "${format}" is not supported.`

const ONE_PER_RULE = [
  { name: 'syntax', body: '<p>x</p>\n  {% break %}', rule: 'syntax', message: expect.stringMatching(/\S/), column: 3 },
  { name: 'unsupported-tag', body: '<p>x</p>\n  {% echo title %}', rule: 'unsupported-tag', message: unsupportedTag('echo'), column: 3 },
  { name: 'unknown-variable', body: '<section>\n  <h1>{{ titel }}</h1>\n</section>', rule: 'unknown-variable', message: unknownVariable('titel'), column: 10 },
  { name: 'reserved-variable', body: '<p>x</p>\n  {% assign passthrough = 1 %}', rule: 'reserved-variable', message: reservedVariable('passthrough'), column: 3 },
  { name: 'unknown-filter', body: '<p>x</p>\n  {{ title|nope }}', rule: 'unknown-filter', message: 'There is no filter "nope".', column: 12 },
  { name: 'filter-arguments', body: '<p>x</p>\n  {{ title|upcase: 1 }}', rule: 'filter-arguments', message: filterArguments('upcase'), column: 12 },
  { name: 'date-format', body: "<p>x</p>\n  {{ title|date: '%Z' }}", rule: 'date-format', message: dateFormat('%Z'), column: 12 },
  { name: 'unsupported-element', body: '<p>x</p>\n  <script></script>', rule: 'unsupported-element', message: unsupportedElement('script'), column: 3 },
  { name: 'refused-attribute', body: '<p>x</p>\n  <p onclick="a()">x</p>', rule: 'refused-attribute', message: refusedAttribute('onclick'), column: 6 },
  { name: 'script-url', body: '<p>x</p>\n  <a href="javascript:alert(1)">x</a>', rule: 'script-url', message: scriptUrl('href'), column: 6 },
  { name: 'misplaced-child', body: '<p>x</p>\n  <p title="{{ cards }}">x</p>', rule: 'misplaced-child', message: misplacedChild('cards'), column: 16 }
]

const PLACING_TAGS = ['render', 'include', 'section'].map(name => ({ name }))

const OUT_OF_PLACE_TAGS = [
  { name: 'a break outside a for', body: '{% break %}' },
  { name: 'a continue outside a for', body: '{% continue %}' },
  { name: 'a break in an if outside a for', body: '{% if flag %}{% break %}{% endif %}' },
  { name: 'an element inside capture', body: '{% capture c %}<b>x</b>{% endcapture %}' },
  { name: 'a void element in a branch inside capture', body: '{% capture c %}{% if flag %}<br>{% endif %}{% endcapture %}' },
  { name: 'an elsif outside its tag', body: '{% elsif flag %}' },
  { name: 'an else outside its tag', body: '{% else %}' },
  { name: 'a when outside its tag', body: '{% when 1 %}' },
  { name: 'a when in an if', body: '{% if flag %}{% when 1 %}{% endif %}' },
  { name: 'an elsif in a case', body: '{% case title %}{% when 1 %}a{% elsif flag %}b{% endcase %}' },
  { name: 'an elsif in a for', body: '{% for i in (1..2) %}{% elsif flag %}{% endfor %}' },
  { name: 'an elsif after the else', body: '{% if flag %}a{% else %}b{% elsif flag %}c{% endif %}' },
  { name: 'a second else', body: '{% if flag %}a{% else %}b{% else %}c{% endif %}' },
  { name: 'a when after the else', body: '{% case title %}{% else %}a{% when 1 %}b{% endcase %}' },
  { name: 'text before the first when', body: '{% case title %}x{% when 1 %}a{% endcase %}' },
  { name: 'an element before the first when', body: '{% case title %}<br>{% when 1 %}a{% endcase %}' },
  { name: 'an output before the first when', body: '{% case title %}{{ title }}{% when 1 %}a{% endcase %}' },
  { name: 'an assign in an attribute', body: '<p title="{% assign a = 1 %}"></p>' },
  { name: 'a capture in an attribute', body: '<p title="{% capture a %}x{% endcapture %}"></p>' },
  { name: 'a for around an attribute', body: '<p {% for i in (1..2) %}title="x"{% endfor %}></p>' }
].map(each => ({ ...each, rule: 'syntax' }))

const WRONG_TAGS = [...OUT_OF_PLACE_TAGS, { name: 'a tag in capitals', body: '{% IF x %}', rule: 'unsupported-tag' }]

const NOT_WHOLE = [
  { name: 'a doctype', fault: '<!DOCTYPE html>' },
  { name: 'a comment without an end', fault: '<!-- open' },
  { name: 'a missing closing tag', fault: '<div>' },
  { name: 'a stray closing tag', fault: '</div>' },
  { name: 'a closing tag of another element', fault: '<p></div>' },
  { name: 'an element name with an underscore', fault: '<my_el></my_el>' },
  { name: 'an element name with a colon', fault: '<a:b></a:b>' },
  { name: 'an attribute name starting with a digit', fault: '<p 1a="x"></p>' },
  { name: 'an attribute name starting with @', fault: '<p @click="x"></p>' },
  { name: 'an attribute name starting with a colon', fault: '<p :class="x"></p>' },
  { name: 'a computed element name', fault: '<{{ title }}></{{ title }}>' },
  { name: 'a computed attribute name', fault: '<p {{ title }}="x"></p>' },
  { name: 'a partly computed attribute name', fault: '<p data-{{ title }}="x"></p>' },
  { name: 'a filter without a name', fault: '{{ title | }}' },
  { name: 'two expressions in one output', fault: '{{ title title }}' },
  { name: 'an if without a condition', fault: '{% if %}x{% endif %}' },
  { name: 'more than the name in an else', fault: '{% if flag %}x{% else flag %}y{% endif %}' },
  { name: 'more than the name in the else of a for', fault: '{% for i in (1..2) %}x{% else flag %}y{% endfor %}' },
  { name: 'more than the name in the else of a case', fault: '{% case title %}{% when 1 %}x{% else flag %}y{% endcase %}' },
  { name: 'more than the name in a closing tag', fault: '{% if flag %}x{% endif flag %}' },
  { name: 'more than the name in the closing tag of a for', fault: '{% for i in (1..2) %}x{% endfor i %}' },
  { name: 'more than the name in the closing tag of a capture', fault: '{% capture a %}x{% endcapture a %}' },
  { name: 'more than the name in a raw', fault: '{% raw x %}y{% endraw %}' },
  { name: 'more than the name in the closing tag of a comment', fault: '{% comment %}y{% endcomment x %}' },
  { name: 'more than the name in a closing tag around an attribute', fault: '<p {% if flag %}hidden{% endif flag %}></p>' },
  { name: 'an assign without a name', fault: '{% assign = 1 %}' },
  { name: 'an element opened in a loop and closed after it', fault: '{% for i in (1..2) %}<div>{% endfor %}</div>' },
  { name: 'a self-closed element that is not void', fault: '<div/>' },
  { name: 'two paragraphs that are not closed', fault: '<p>a<p>b' }
].map(({ name, fault }) => ({ name, body: `<br>\n${fault}`, line: 2, rules: ['syntax'] }))

const OPENED_AND_CLOSED_APART = [
  { name: 'an element opened in one branch and closed in another', body: '<br>\n{% if flag %}<div>{% else %}</div>{% endif %}' },
  { name: 'an element opened in one if and closed in another', body: '<br>\n{% if flag %}<div>{% endif %}x{% if flag %}</div>{% endif %}' }
].map(each => ({ ...each, line: 2, rules: ['syntax', 'syntax'] }))

const FRONT_MATTER = { name: 'a front matter', body: '---\nkey: value\n---\n<p></p>', line: 1, rules: ['syntax'] }

const DROPPED_BY_THE_PARSER = ['<a =x></a>', '<a "y"></a>', '<a b="1" = c></a>', '<a / b></a>'].map(body => ({ name: body, body }))

const KNOWN_NAMES = [
  { name: 'an attribute', body: '{{ title }}' },
  { name: 'passthrough', body: '{{ passthrough.x }}' },
  { name: 'after its assign', body: '{% assign a = 1 %}{{ a }}' },
  { name: 'after its capture', body: '{% capture a %}x{% endcapture %}{{ a }}' },
  { name: 'after the branch that assigns it', body: '{% if flag %}{% assign a = 1 %}{% endif %}{{ a }}' },
  { name: 'after the loop that assigns it', body: '{% for i in (1..2) %}{% assign a = i %}{% endfor %}{{ a }}' },
  { name: 'a loop variable inside its loop', body: '{% for i in (1..2) %}{{ i }}{% endfor %}' },
  { name: 'forloop inside a loop', body: '{% for i in (1..2) %}{{ forloop.index }}{% endfor %}' },
  { name: 'an attribute name assigned again', body: '{% assign title = 1 %}{{ title }}' },
  { name: 'a name with an underscore and digits', body: '{% assign _a1 = 1 %}{{ _a1 }}' }
]

const UNKNOWN_NAMES = [
  { name: 'any other name', body: '{{ other }}', variableName: 'other' },
  { name: 'before its assign', body: '{{ a }}{% assign a = 1 %}', variableName: 'a' },
  { name: 'before its capture', body: '{{ a }}{% capture a %}x{% endcapture %}', variableName: 'a' },
  { name: 'a loop variable after its loop', body: '{% for i in (1..2) %}{% endfor %}{{ i }}', variableName: 'i' },
  { name: 'a loop variable assigned in its loop, after it', body: '{% for i in (1..2) %}{% assign i = 1 %}{% endfor %}{{ i }}', variableName: 'i' },
  { name: 'a loop variable captured in its loop, after it', body: '{% for i in (1..2) %}{% capture i %}x{% endcapture %}{% endfor %}{{ i }}', variableName: 'i' },
  { name: 'forloop outside a loop', body: '{{ forloop.index }}', variableName: 'forloop' },
  { name: 'in a condition', body: '{% if other %}x{% endif %}', variableName: 'other' },
  { name: 'as the list of a loop', body: '{% for i in other %}{% endfor %}', variableName: 'other' },
  { name: 'as the member of a lookup', body: '{{ passthrough[other] }}', variableName: 'other' }
]

const WRONG_NAMES = [
  { name: 'assign to a name with a dash', body: '{% assign a-b = 1 %}' },
  { name: 'capture to a name with a dash', body: '{% capture a-b %}x{% endcapture %}' },
  { name: 'a loop variable with a dash', body: '{% for a-b in (1..2) %}{% endfor %}' },
  { name: 'assign to a name outside ASCII', body: '{% assign é = 1 %}' }
]

const KNOWN_NAME_CASES = [
  ...KNOWN_NAMES.map(({ name, body }) => ({ name, body, rules: [] as string[], message: undefined })),
  ...UNKNOWN_NAMES.map(({ name, body, variableName }) => ({ name, body, rules: ['unknown-variable'], message: unknownVariable(variableName) })),
  ...WRONG_NAMES.map(({ name, body }) => ({ name, body, rules: ['syntax'], message: undefined }))
]

const RESERVED_GIVEN = ['passthrough', 'forloop'].flatMap(given => [
  { name: `assign ${given}`, given, body: `{% assign ${given} = 1 %}` },
  { name: `capture ${given}`, given, body: `{% capture ${given} %}x{% endcapture %}` },
  { name: `for ${given}`, given, body: `{% for ${given} in (1..2) %}x{% endfor %}` }
])

// LIQUID.TEMPLATE-4, SDK.RENDER-2
const UNBUILDABLE = [
  { name: 'script', body: '<script>{{ missing }}</script>' },
  { name: 'iframe', body: '<iframe><p onclick="a()">{{ missing }}</p></iframe>' },
  { name: 'object', body: '<object>{{ missing | nope }}</object>' },
  { name: 'embed', body: '<embed>' },
  { name: 'link', body: '<link>' },
  { name: 'base', body: '<base>' },
  { name: 'meta', body: '<meta>' },
  { name: 'frame', body: '<frame></frame>' },
  { name: 'frameset', body: '<frameset><p>{{ missing }}</p></frameset>' },
  { name: 'style', body: '<style>p { color: {{ missing }} }</style>' },
  { name: 'svg', body: '<svg><script></script><a href="javascript:x">{{ missing }}</a></svg>' },
  { name: 'math', body: '<math><style></style>{{ missing }}</math>' },
  { name: 'template', body: '<template><script></script>{{ missing }}</template>' }
].map(each => ({ ...each, element: each.name }))

const UNBUILDABLE_CASES = [...UNBUILDABLE, { name: '<SCRIPT>', body: '<SCRIPT></SCRIPT>', element: 'script' }]

const EXPRESSIONS_OUT_OF_PLACE = [
  { name: 'a comparison in an output', body: '{{ title == title }}' },
  { name: 'a comparison in an assign', body: '{% assign x = flag == flag %}' },
  { name: 'a range in an output', body: '{{ (1..3) }}' },
  { name: 'blank in an assign', body: '{% assign x = blank %}' },
  { name: 'empty in an output', body: '{{ empty }}' },
  { name: 'empty beside an order', body: '{% if title > empty %}x{% endif %}' },
  { name: 'the comparator <>', body: "{% if title <> 'a' %}x{% endif %}" },
  { name: 'parentheses', body: '{% if (flag) %}x{% endif %}' },
  { name: 'parentheses around an or', body: '{% if flag and (flag or flag) %}x{% endif %}' },
  { name: 'offset: continue', body: '{% for i in (1..3) offset: continue %}{% endfor %}' },
  { name: 'reversed after limit', body: '{% for i in (1..3) limit: 2 reversed %}{% endfor %}' },
  { name: 'another argument of a for', body: '{% for i in (1..3) step: 2 %}{% endfor %}' }
]

const CHILD_SOURCES = [
  { name: 'a slot', child: 'cards', variableName: 'cards', around: (use: string) => use },
  { name: 'an item', child: 'cards[0]', variableName: 'cards', around: (use: string) => use },
  { name: 'first', child: 'cards.first', variableName: 'cards', around: (use: string) => use },
  { name: 'a loop variable', child: 'card', variableName: 'card', around: (use: string) => `{% for card in cards %}${use}{% endfor %}` },
  { name: 'an assigned name', child: 'kept', variableName: 'kept', around: (use: string) => `{% assign kept = cards %}${use}` }
]

const CHILD_PLACES = [
  { name: 'an attribute', use: (child: string) => `<p title="{{ ${child} }}">a</p>` },
  { name: 'a filter', use: (child: string) => `{{ ${child} | upcase }}` },
  { name: 'capture', use: (child: string) => `{% capture c %}{{ ${child} }}{% endcapture %}` }
]

const GIVEN_BY_FILTERS = ['first', 'last', 'reverse'].map(filter => ({
  name: `what ${filter} gives, assigned, in an attribute`,
  body: `{% assign kept = cards | ${filter} %}<p title="{{ kept }}">a</p>`,
  variableName: 'kept'
}))

const MISPLACED_CHILDREN = [
  ...CHILD_SOURCES.flatMap(source => CHILD_PLACES.map(place => ({
    name: `${source.name} in ${place.name}`,
    body: source.around(place.use(source.child)),
    variableName: source.variableName
  }))),
  ...GIVEN_BY_FILTERS,
  { name: 'cards | first | upcase', body: '{{ cards | first | upcase }}', variableName: 'cards' }
]

const REFUSED_ATTRIBUTES = [
  { name: 'onclick', body: '<p onclick="a()">x</p>', attribute: 'onclick' },
  { name: 'ONCLICK', body: '<p ONCLICK="a()">x</p>', attribute: 'onclick' },
  { name: 'onfoo', body: '<p onfoo="a()">x</p>', attribute: 'onfoo' },
  { name: 'onclick without a value', body: '<p onclick>x</p>', attribute: 'onclick' },
  { name: 'onclick around an attribute', body: '<p {% if flag %}onclick="a()"{% endif %}>x</p>', attribute: 'onclick' },
  { name: 'srcdoc', body: '<p srcdoc="x">x</p>', attribute: 'srcdoc' },
  { name: 'SrcDoc', body: '<p SrcDoc="x">x</p>', attribute: 'srcdoc' }
]

// LIQUID.OUTPUT-4
const SCRIPT_ADDRESSES = [
  { name: 'href', body: '<a href="javascript:a()">x</a>', attribute: 'href' },
  { name: 'src', body: '<img src="javascript:a()">', attribute: 'src' },
  { name: 'action', body: '<form action="javascript:a()"></form>', attribute: 'action' },
  { name: 'formaction', body: '<button formaction="javascript:a()">x</button>', attribute: 'formaction' },
  { name: 'the attribute in capitals', body: '<a HREF="javascript:a()">x</a>', attribute: 'href' },
  { name: 'the address in capitals', body: '<a href="JaVaScRiPt:a()">x</a>', attribute: 'href' },
  { name: 'a decimal character reference', body: '<a href="&#106;avascript:a()">x</a>', attribute: 'href' },
  { name: 'a hexadecimal character reference', body: '<a href="&#x6A;avascript:a()">x</a>', attribute: 'href' },
  { name: 'a referenced colon', body: '<a href="javascript&colon;a()">x</a>', attribute: 'href' },
  { name: 'a referenced tab', body: '<a href="java&Tab;script:a()">x</a>', attribute: 'href' },
  { name: 'a line break', body: '<a href="java\nscript:a()">x</a>', attribute: 'href' },
  { name: 'a space before', body: '<a href=" javascript:a()">x</a>', attribute: 'href' },
  { name: 'vbscript', body: '<a href="vbscript:a()">x</a>', attribute: 'href' },
  { name: 'text before an output', body: '<a href="javascript:{{ title }}">x</a>', attribute: 'href' },
  { name: 'in a branch', body: '<a href="{% if flag %}javascript:a(){% endif %}">x</a>', attribute: 'href' },
  { name: 'in two equal whens', body: '<a href="{% case flag %}{% when true %}java{% when true %}script:a(){% endcase %}">x</a>', attribute: 'href' },
  { name: 'in two turns of a loop', body: '<a href="{% for i in (1..2) %}{% if i == 1 %}java{% else %}script:a(){% endif %}{% endfor %}">x</a>', attribute: 'href' },
  { name: 'after a case that may do nothing', body: '<a href="{% case title %}{% when 1 %}/a?{% endcase %}javascript:a()">x</a>', attribute: 'href' },
  { name: 'after a loop that may not run', body: '<a href="{% for i in passthrough.list %}/a?{% endfor %}javascript:a()">x</a>', attribute: 'href' },
  { name: 'after continue', body: '<a href="{% for i in (1..1) %}java{% continue %}x{% endfor %}script:a()">x</a>', attribute: 'href' },
  { name: 'after break', body: '<a href="{% for i in (1..2) %}java{% break %}x{% endfor %}script:a()">x</a>', attribute: 'href' },
  { name: 'after break in the else of a loop', body: '<a href="{% for i in (1..2) %}{% for j in passthrough.list %}{% else %}java{% break %}{% endfor %}x{% endfor %}script:a()">x</a>', attribute: 'href' }
]

// LIQUID.ADAPTER-3, LIQUID.TEMPLATE-3
const LIQUID_WORDS = [
  ...['blank', 'empty', 'false', 'forloop', 'in', 'nil', 'null', 'true'].map(word => ({ word, rule: 'reserved-variable' })),
  ...['and', 'contains', 'or'].map(word => ({ word, rule: 'syntax' }))
]

interface Signature { name: string, required: string[], optional: string[] }

const takes = (name: string, required: string[] = [], optional: string[] = []): Signature => ({ name, required, optional })

// LIQUID.FILTER-1
const SIGNATURES = [
  takes('append', ["'a'"]), takes('prepend', ["'a'"]), takes('capitalize'), takes('downcase'), takes('upcase'),
  takes('strip'), takes('replace', ["'a'", "'b'"]), takes('remove', ["'a'"]), takes('slice', ['1'], ['2']),
  takes('split', ["','"]), takes('truncate', ['2'], ["'.'"]), takes('truncatewords', ['2'], ["'.'"]), takes('url_encode'),
  takes('plus', ['1']), takes('minus', ['1']), takes('times', ['1']), takes('divided_by', ['1']), takes('modulo', ['1']),
  takes('round', [], ['1']), takes('floor'), takes('ceil'), takes('abs'), takes('at_least', ['1']), takes('at_most', ['1']),
  takes('size'), takes('first'), takes('last'), takes('join', [], ["','"]), takes('reverse'), takes('uniq'),
  takes('sort', [], ["'k'"]), takes('map', ["'k'"]), takes('where', ["'k'"], ["'v'"]), takes('default', ["'d'"]),
  takes('date', ["'%Y'"])
]

const applying = (filter: string, args: string[]): string =>
  `{{ title | ${filter}${args.length === 0 ? '' : `: ${args.join(', ')}`} }}`

const tooMany = ({ name, required, optional }: Signature) =>
  ({ name: `${name} with one too many`, filter: name, body: applying(name, [...required, ...optional, "'extra'"]) })

const tooFew = ({ name, required }: Signature) =>
  ({ name: `${name} with one too few`, filter: name, body: applying(name, required.slice(0, -1)) })

const unknownName = ({ name, required }: Signature) =>
  ({ name: `${name} with an unknown name`, filter: name, body: applying(name, [...required, 'nope: true']) })

const WRONG_ARGUMENTS = [
  ...SIGNATURES.map(tooMany),
  ...SIGNATURES.filter(signature => signature.required.length > 0).map(tooFew),
  ...SIGNATURES.map(unknownName),
  { name: 'allow_false on another filter', filter: 'upcase', body: applying('upcase', ['allow_false: true']) }
]

const UNSUPPORTED_FORMATS = ['%Z', '%-', '%', '%q', '%-A', '%-a', '%-B', '%-b', '%-p', '%-%'].map(format => ({
  name: format,
  body: `{{ title | date: '${format}' }}`,
  message: dateFormat(format)
}))

const WRONG_FORMATS = [
  ...UNSUPPORTED_FORMATS,
  { name: 'a variable', body: '{{ title | date: title }}', message: undefined },
  { name: 'an assigned text', body: "{% assign f = '%Y' %}{{ title | date: f }}", message: undefined }
]

describe('what a template is refused for', () => {
  it.each(ONE_PER_RULE)('LIQUID.ADAPTER-4: each rule has its message and place: $name', async ({ body, rule, message, column }) => {
    const diagnostics = await analyzed(body)

    expect(diagnostics).toEqual([{ type: 'language-rule', severity: 'fatal', rule, message, line: 2, column }])
  })

  it('LIQUID.ADAPTER-4: every fault is reported, in the order of the template', async () => {
    const diagnostics = await analyzed('<p>{{ title | nope }}</p>\n<p>{{ missing }}</p>\n{% echo title %}')

    expect(rulesOf(diagnostics)).toStrictEqual(['unknown-filter', 'unknown-variable', 'unsupported-tag'])
    expect(diagnostics.map(diagnostic => diagnostic.line)).toStrictEqual([1, 2, 3])
  })

  it('LIQUID.ADAPTER-4: a fault of the parser is reported alone', async () => {
    const template = '<p>{{ missing }}</p>\n<div>'

    await expectRules(template, ['syntax'])
    const compiled = await compile(template, VARIABLES)

    expect(rulesOf(compiled.diagnostics)).toStrictEqual(['syntax'])
    expect(compiled.executableCode).toBeUndefined()
  })

  it.each(PLACING_TAGS)('LIQUID.ADAPTER-4: a tag that places a component says what to do: $name', async ({ name }) => {
    const [diagnostic] = await expectRules(`{% ${name} 'card' %}`, ['unsupported-tag'])

    expect(diagnostic.message).toBe(`${unsupportedTag(name)} Give this component a slot, and choose its children in the composition.`)
  })

  it.each(WRONG_TAGS)('LIQUID.TEMPLATE-1: a tag out of place is refused: $name', async ({ body, rule }) => {
    await expectRules(body, [rule])
  })

  it.each([...NOT_WHOLE, ...OPENED_AND_CLOSED_APART, FRONT_MATTER])('LIQUID.TEMPLATE-2: a template that is not whole is refused: $name', async ({ body, line, rules }) => {
    const [diagnostic] = await expectRules(body, rules)

    expect(diagnostic.line).toBe(line)
    expect(diagnostic.column).toEqual(expect.any(Number))
  })

  it.each([
    { name: 'dashes', body: '{%- if flag -%}a{%- else -%}b{%- endif -%}' },
    { name: 'no space', body: '{%if flag%}a{%else%}b{%endif%}' },
    { name: 'line breaks', body: '{%\n  raw\n%}a{%\n  endraw\n%}' }
  ])('LIQUID.TEMPLATE-2: a tag may be written closely or widely: $name', async ({ body }) => {
    await expectAccepted(body)
  })

  it.each(DROPPED_BY_THE_PARSER)('LIQUID.TEMPLATE-2: what the parser drops from a tag is refused: $name', async ({ body }) => {
    await expectRules(body, ['syntax'])
  })

  it.each([
    { name: 'elements', at: (depth: number) => `${'<div>'.repeat(depth)}${'</div>'.repeat(depth)}` },
    { name: 'members of members', at: (depth: number) => `{{ passthrough${'[0]'.repeat(depth)} }}` }
  ])('LIQUID.TEMPLATE-2: 500 deep is accepted, and one more is not: $name', async ({ at }) => {
    await expectAccepted(at(500))
    await expectRules(at(501), ['syntax'])
  })

  it('LIQUID.TEMPLATE-2: 3000 nested elements are refused, not thrown', async () => {
    await expectRules(`${'<div>'.repeat(3000)}${'</div>'.repeat(3000)}`, ['syntax'])
  })

  it.each(KNOWN_NAME_CASES)('LIQUID.TEMPLATE-3: a name is known where the statement says: $name', async ({ body, rules, message }) => {
    if (rules.length === 0) return await expectAccepted(body)

    const [diagnostic] = await expectRules(body, rules)

    if (message !== undefined) expect(diagnostic.message).toBe(message)
  })

  it.each(RESERVED_GIVEN)('LIQUID.TEMPLATE-3: a reserved name cannot be given: $name', async ({ body, given }) => {
    const [diagnostic] = await expectRules(body, ['reserved-variable'])

    expect(diagnostic.message).toBe(reservedVariable(given))
  })

  it.each(UNBUILDABLE_CASES)('LIQUID.TEMPLATE-4: an element that cannot be built is refused, in any case: $name', async ({ body, element }) => {
    const [diagnostic] = await expectRules(body, ['unsupported-element'])

    expect(diagnostic.message).toBe(unsupportedElement(element))
  })

  it.each(EXPRESSIONS_OUT_OF_PLACE)('LIQUID.VALUE-3, LIQUID.VALUE-4: an expression out of place is refused: $name', async ({ body }) => {
    await expectRules(body, ['syntax'])
  })

  it.each(MISPLACED_CHILDREN)('LIQUID.OUTPUT-3: a child outside its place is refused: $name', async ({ body, variableName }) => {
    const [diagnostic] = await expectRules(body, ['misplaced-child'])

    expect(diagnostic.message).toBe(misplacedChild(variableName))
  })

  it.each(REFUSED_ATTRIBUTES)('LIQUID.OUTPUT-4: an attribute that could run a script is refused: $name', async ({ body, attribute }) => {
    const [diagnostic] = await expectRules(body, ['refused-attribute'])

    expect(diagnostic.message).toBe(refusedAttribute(attribute))
  })

  it.each(SCRIPT_ADDRESSES)('LIQUID.OUTPUT-4: a script address written out is refused: $name', async ({ body, attribute }) => {
    const [diagnostic] = await expectRules(body, ['script-url'])

    expect(diagnostic.message).toBe(scriptUrl(attribute))
  })

  it('LIQUID.OUTPUT-4: a script address that nothing writes is accepted', async () => {
    await expectAccepted('<a href="{% for i in (1..2) %}java{% break %}script:a(){% endfor %}">x</a>')
    await expectAccepted('<a href="{% case title %}{% when 1 %}/a?{% else %}/b?{% endcase %}javascript:a()">x</a>')
    await expectAccepted('<a href="{% for i in passthrough.list %}/a?{% else %}/b?{% endfor %}javascript:a()">x</a>')
  })

  it.each(LIQUID_WORDS)('LIQUID.TEMPLATE-3: a word of Liquid cannot be given: $word', async ({ word, rule }) => {
    for (const body of [`{% assign ${word} = 1 %}`, `{% capture ${word} %}a{% endcapture %}`, `{% for ${word} in (1..2) %}{% endfor %}`]) {
      const [diagnostic] = await expectRules(body, [rule])

      if (rule === 'reserved-variable') expect(diagnostic.message).toBe(reservedVariable(word))
    }
  })

  it('LIQUID.OUTPUT-4, LIQUID.TEMPLATE-2: an address in 400 nested loops is checked in under a second', async () => {
    const nested = (text: string): string =>
      `<a href="${'{% for i in (1..2) %}'.repeat(400)}${text}${'{% endfor %}'.repeat(400)}">x</a>`
    const started = performance.now()

    await expectAccepted(nested('java'))
    await expectRules(nested('{% if flag %}java{% else %}script:a(){% endif %}'), ['script-url'])

    expect(performance.now() - started).toBeLessThan(1000)
  })

  it.each([
    { name: 'a known filter', body: '{{ title | default: 1, allow_false: true, allow_false: false }}', rule: 'filter-arguments' },
    { name: 'a known filter, short of one argument too', body: '{{ title | default: allow_false: true, allow_false: false }}', rule: 'filter-arguments' },
    { name: 'an unknown filter', body: '{{ title | nope: a: 1, a: 2 }}', rule: 'unknown-filter' }
  ])('LIQUID.FILTER-1, LIQUID.ADAPTER-4: an argument named twice is one fault: $name', async ({ body, rule }) => {
    await expectRules(body, [rule])
  })

  it.each(WRONG_ARGUMENTS)('LIQUID.FILTER-1: arguments that a filter does not take are refused: $name', async ({ body, filter }) => {
    const [diagnostic] = await expectRules(body, ['filter-arguments'])

    expect(diagnostic.message).toBe(filterArguments(filter))
  })

  it.each(WRONG_FORMATS)('LIQUID.FILTER-6: a format that is not supported is refused: $name', async ({ body, message }) => {
    const [diagnostic] = await expectRules(body, ['date-format'])

    if (message !== undefined) expect(diagnostic.message).toBe(message)
  })
})
