/* global ADDRESS_ATTRIBUTES, REFUSED_ATTRIBUTES, HANDLER_PREFIX, SCRIPT_SCHEMES, REFUSED_IN_TEXT */
/* eslint-disable @typescript-eslint/no-unused-vars */
/** @typedef {{ element: (tag: string) => Element, text: (value: string) => Text, fragment: () => DocumentFragment }} Dom */
/** @typedef {'fuel' | 'depth' | 'allocation'} Guard */
/** @typedef {Record<Guard, number>} Ceilings */
/** @typedef {{ dom: Dom, limits: Ceilings, left: Ceilings, tools: Element, root: DocumentFragment, made: Set<Node>, children: Map<unknown, Node[]> }} Run */
/** @typedef {{ length: number, item: (at: number) => unknown }} Items */

/** @param {Dom} dom @param {Ceilings} limits @returns {Run} */
function begin (dom, limits) {
  requireCeilings(limits)
  return {
    dom,
    limits,
    left: { fuel: limits.fuel, depth: limits.depth, allocation: limits.allocation },
    tools: dom.element('div'),
    root: dom.fragment(),
    made: new Set(),
    children: new Map()
  }
}

// LIQUID.ADAPTER-5
/** @param {Ceilings} limits */
function requireCeilings (limits) {
  for (const limit of [limits.fuel, limits.depth, limits.allocation]) {
    if (!Number.isFinite(limit) || limit <= 0) {
      throw Object.assign(new Error('A ceiling must be a positive number.'), { name: 'GuardBudgetInvalid' })
    }
  }
}

/** @param {Run} run @param {Guard} guard */
function exhausted (run, guard) {
  const limit = run.limits[guard]
  return Object.assign(new Error('The ' + guard + ' ceiling of ' + limit + ' is spent.'), { name: 'GuardExhausted', guard, limit })
}

/** @param {Run} run @param {Guard} guard @param {number} amount */
function spend (run, guard, amount) {
  if (amount > run.left[guard]) throw exhausted(run, guard)
  run.left[guard] -= amount
}

/** @param {Run} run @param {number} length */
function afford (run, length) {
  if (length > run.left.allocation) throw exhausted(run, 'allocation')
}

/** @param {Run} run @param {string} text */
function spent (run, text) {
  spend(run, 'allocation', text.length)
  return text
}

/** @param {unknown} value */
function present (value) {
  return value === undefined || typeof value === 'function' ? null : value
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isObject (value) {
  return typeof value === 'object' && value !== null
}

/** @param {Run} run @param {unknown} list */
function slot (run, list) {
  if (!Array.isArray(list)) return
  for (const child of list) if (isObject(child)) run.children.set(child, nodesOf(child))
}

/** @param {any} child @returns {Node[]} */
function nodesOf (child) {
  return child.nodeType === 11 ? Array.from(child.childNodes) : [child]
}

/** @param {Run} run @param {Node} parent @param {Node} node */
function append (run, parent, node) {
  run.tools.appendChild.call(parent, node)
}

/** @param {Run} run @param {Node} parent @param {string} name */
function element (run, parent, name) {
  spend(run, 'allocation', 1)
  const made = run.dom.element(name)
  run.made.add(made)
  append(run, parent, made)
  return made
}

/** @param {Run} run @param {Node} parent @param {string} text */
function write (run, parent, text) {
  if (text !== '') append(run, parent, run.dom.text(spent(run, text)))
}

/** @param {unknown} value */
function scalarText (value) {
  if (typeof value === 'string') return value
  return typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''
}

/** @param {Run} run @param {unknown[]} list @returns {Generator<unknown, void, undefined>} */
function * leaves (run, list) {
  const open = [{ list, at: 0 }]
  while (open.length > 0) {
    const top = open[open.length - 1]
    if (top.at === top.list.length) {
      open.pop()
      if (open.length > 0) run.left.depth += 1
      continue
    }
    spend(run, 'fuel', 1)
    const item = top.list[top.at++]
    if (Array.isArray(item)) {
      spend(run, 'depth', 1)
      open.push({ list: item, at: 0 })
    } else yield item
  }
}

// LIQUID.OUTPUT-1
/** @param {Run} run @param {Node} parent @param {unknown} value */
function place (run, parent, value) {
  const nodes = run.children.get(value)
  if (nodes === undefined) write(run, parent, scalarText(value))
  else for (const node of nodes) append(run, parent, node)
}

/** @param {Run} run @param {Node} parent @param {unknown} value */
function output (run, parent, value) {
  if (!Array.isArray(value)) place(run, parent, value)
  else for (const leaf of leaves(run, value)) place(run, parent, leaf)
}

/** @param {Run} run @param {unknown} value */
function shown (run, value) {
  if (!Array.isArray(value)) return spent(run, scalarText(value))
  let text = ''
  for (const leaf of leaves(run, value)) text += spent(run, scalarText(leaf))
  return text
}

/** @param {Run} run @param {unknown} value */
function textOf (run, value) {
  return Array.isArray(value) ? shown(run, value) : scalarText(value)
}

/** @param {unknown} value @returns {unknown[]} */
function listOf (value) {
  if (Array.isArray(value)) return value
  return present(value) === null ? [] : [value]
}

/** @param {unknown} value */
function numberOf (value) {
  if (typeof value === 'number') return Number.isNaN(value) ? 0 : value
  if (typeof value !== 'string' || !/^-?\d+(\.\d+)?$/.test(value.trim())) return 0
  return Number(value.trim())
}

/** @param {string} text */
function codePoints (text) {
  let count = 0
  for (let at = 0; at < text.length; at += unitsAt(text, at)) count += 1
  return count
}

/** @param {string} text @param {number} at */
function unitsAt (text, at) {
  return (text.codePointAt(at) ?? 0) > 0xffff ? 2 : 1
}

/** @param {unknown[]} list @param {unknown} key */
function itemOf (list, key) {
  if (key === 'size') return list.length
  if (key === 'first') return list[0]
  if (key === 'last') return list[list.length - 1]
  if (typeof key !== 'number' || !Number.isInteger(key)) return null
  const at = key < 0 ? list.length + key : key
  return at >= 0 && at < list.length ? list[at] : null
}

// LIQUID.VALUE-2
/** @param {Run} run @param {unknown} value @param {unknown} key @returns {unknown} */
function member (run, value, key) {
  if (Array.isArray(value)) return present(itemOf(value, key))
  if (typeof value === 'string') return key === 'size' ? codePoints(value) : null
  if (!isObject(value) || run.children.has(value) || typeof key !== 'string') return null
  return Object.prototype.hasOwnProperty.call(value, key) ? present(value[key]) : null
}

// LIQUID.VALUE-3
/** @param {unknown} value */
function truthy (value) {
  return value !== false && present(value) !== null
}

/** @param {unknown} left @param {unknown} right */
function equals (left, right) {
  if (present(left) === null) return present(right) === null
  const kind = typeof left
  return (kind === 'string' || kind === 'number' || kind === 'boolean') && left === right
}

/** @param {unknown} value @param {unknown[]} others */
function equalsAny (value, others) {
  return others.some(other => equals(value, other))
}

/** @param {unknown} left @param {unknown} right */
function areComparable (left, right) {
  return typeof left === typeof right && (typeof left === 'number' || typeof left === 'string')
}

/** @param {any} left @param {any} right */
function compare (left, right) {
  if (!areComparable(left, right)) return NaN
  if (left < right) return -1
  if (left > right) return 1
  return left === right ? 0 : NaN
}

/** @param {Run} run @param {unknown} whole @param {unknown} part */
function contains (run, whole, part) {
  if (typeof whole === 'string') return typeof part === 'string' && whole.includes(part)
  if (!Array.isArray(whole)) return false
  for (let at = 0; at < whole.length; at++) {
    spend(run, 'fuel', 1)
    if (equals(whole[at], part)) return true
  }
  return false
}

/** @param {Run} run @param {unknown} value */
function isEmpty (run, value) {
  if (typeof value === 'string' || Array.isArray(value)) return value.length === 0
  if (!isObject(value) || run.children.has(value)) return false
  return Object.prototype.toString.call(value) !== '[object Date]' && Object.getOwnPropertyNames(value).length === 0
}

/** @param {Run} run @param {unknown} value */
function isBlank (run, value) {
  if (value === false || present(value) === null) return true
  return typeof value === 'string' ? value.trim() === '' : isEmpty(run, value)
}

// LIQUID.VALUE-4
/** @param {unknown} value @returns {Items} */
function listItems (value) {
  const list = Array.isArray(value) ? value : []
  return { length: list.length, item: at => present(list[at]) }
}

/** @param {unknown} from @param {unknown} to @returns {Items} */
function rangeItems (from, to) {
  const first = boundOf(from)
  return { length: Math.max(0, boundOf(to) - first + 1), item: at => first + at }
}

/** @param {unknown} value */
function boundOf (value) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 0
}

/** @param {unknown} value */
function countOf (value) {
  return typeof value === 'number' && value > 0 ? Math.floor(value) : 0
}

/** @param {Items} items @param {unknown} offset @param {unknown} limit @param {boolean} reversed @returns {Items} */
function slice (items, offset, limit, reversed) {
  const skipped = Math.min(countOf(offset), items.length)
  const length = Math.min(countOf(limit), items.length - skipped)
  return { length, item: at => items.item(skipped + (reversed ? length - 1 - at : at)) }
}

/** @param {number} length @param {number} at @param {object | null} parentloop */
function forloopOf (length, at, parentloop) {
  return {
    index: at + 1,
    index0: at,
    rindex: length - at,
    rindex0: length - at - 1,
    first: at === 0,
    last: at === length - 1,
    length,
    parentloop
  }
}

// LIQUID.OUTPUT-2
/** @param {Run} run @param {string} html */
function boxOf (run, html) {
  const box = run.dom.element('div')
  box.innerHTML = html
  for (const refused of Array.from(box.querySelectorAll(REFUSED_IN_TEXT))) run.tools.remove.call(refused)
  return box
}

/** @param {Run} run @param {Node} parent @param {unknown} value */
function formatted (run, parent, value) {
  if (typeof value !== 'string') return output(run, parent, value)
  const box = boxOf(run, spent(run, value))
  while (box.firstChild !== null) append(run, parent, box.firstChild)
}

/** @param {Run} run @param {unknown} value */
function plain (run, value) {
  if (typeof value !== 'string') return present(value)
  return collapsed(separatedText(boxOf(run, value)))
}

/** @param {Node} root */
function separatedText (root) {
  const parts = []
  /** @type {any[]} */
  const pending = [root]
  while (pending.length > 0) {
    const next = pending.pop()
    if (typeof next === 'string') parts.push(next)
    else if (next.nodeType === 3) parts.push(next.textContent)
    else if (next.nodeType === 1) parts.push(open(pending, next))
  }
  return parts.join('')
}

/** @param {Array<Node | string>} pending @param {Element} opened */
function open (pending, opened) {
  const inline = ['a', 'b', 'code', 'del', 'em', 'i', 's', 'span', 'strong', 'sub', 'sup']
  const space = inline.includes(opened.localName) ? '' : ' '
  pending.push(space)
  for (let at = opened.childNodes.length - 1; at >= 0; at--) pending.push(opened.childNodes[at])
  return space
}

/** @param {string} text */
function collapsed (text) {
  return text.replace(/[\t\n\f\r ]+/g, ' ').replace(/^ | $/g, '')
}

// LIQUID.OUTPUT-4
/** @param {string} address */
function isScriptAddress (address) {
  // eslint-disable-next-line no-control-regex
  const significant = address.replace(/[\u0000-\u0020\u007f-\u00a0]/g, '').toLowerCase()
  return SCRIPT_SCHEMES.some(scheme => significant.startsWith(scheme))
}

/** @param {string} name @param {string} value */
function isRefusedAttribute (name, value) {
  if (name.startsWith(HANDLER_PREFIX) || REFUSED_ATTRIBUTES.includes(name)) return true
  return ADDRESS_ATTRIBUTES.includes(name) && isScriptAddress(value)
}

/** @param {Run} run @param {Element} target @param {string} name @param {string} value */
function attribute (run, target, name, value) {
  if (isRefusedAttribute(name, value)) run.tools.removeAttribute.call(target, name)
  else run.tools.setAttribute.call(target, name, value)
}

// LIQUID.OUTPUT-5
/** @param {Node} node */
function isWhiteSpace (node) {
  return node.nodeType === 3 && /^[\t\n\f\r ]*$/.test(String(node.textContent))
}

/** @param {Run} run @returns {Node} */
function finish (run) {
  const written = Array.from(run.root.childNodes).filter(node => !isWhiteSpace(node))
  if (written.length !== 1 || !run.made.has(written[0])) return run.root
  return run.tools.removeChild.call(run.root, written[0])
}

// LIQUID.FILTER-2
/** @param {Run} run @param {unknown} value */
function upcased (run, value) {
  const text = textOf(run, value)
  afford(run, text.length)
  spend(run, 'allocation', upcasedLength(text))
  return text.toUpperCase()
}

/** @param {string} text */
function upcasedLength (text) {
  let length = 0
  for (const letter of text) length += letter.toUpperCase().length
  return length
}

/** @param {Run} run @param {unknown} value @param {unknown} suffix */
function appended (run, value, suffix) {
  const text = textOf(run, value)
  const added = textOf(run, suffix)
  spend(run, 'allocation', text.length + added.length)
  return text + added
}

/** @param {string} text @param {string} found */
function occurrences (text, found) {
  let count = 0
  for (let at = text.indexOf(found); at !== -1; at = text.indexOf(found, at + found.length)) count += 1
  return count
}

/** @param {Run} run @param {unknown} value @param {unknown} found @param {unknown} replacement */
function replaced (run, value, found, replacement) {
  const text = textOf(run, value)
  const from = textOf(run, found)
  const to = textOf(run, replacement)
  if (from === '') return spent(run, text)
  spend(run, 'allocation', text.length + occurrences(text, from) * (to.length - from.length))
  return withReplaced(text, from, to)
}

/** @param {string} text @param {string} from @param {string} to */
function withReplaced (text, from, to) {
  let made = ''
  let start = 0
  for (let at = text.indexOf(from); at !== -1; at = text.indexOf(from, start)) {
    made += text.slice(start, at) + to
    start = at + from.length
  }
  return made + text.slice(start)
}

/** @param {string} text @param {number} count */
function unitsOf (text, count) {
  let at = 0
  for (let taken = 0; taken < count && at < text.length; taken++) at += unitsAt(text, at)
  return at
}

/** @param {Run} run @param {unknown} value @param {unknown} count @param {unknown} [end] */
function truncated (run, value, count, end = '...') {
  const text = textOf(run, value)
  const most = Math.max(0, Math.floor(numberOf(count)))
  if (codePoints(text) <= most) return spent(run, text)
  const ending = textOf(run, end)
  const kept = unitsOf(text, Math.max(0, most - codePoints(ending)))
  spend(run, 'allocation', kept + ending.length)
  return text.slice(0, kept) + ending
}

/** @param {Run} run @param {unknown} value @param {unknown} prefix */
function prepended (run, value, prefix) {
  const text = textOf(run, value)
  const added = textOf(run, prefix)
  spend(run, 'allocation', text.length + added.length)
  return added + text
}

/** @param {string} text */
function downcasedLength (text) {
  let length = 0
  for (const letter of text) length += letter.toLowerCase().length
  return length
}

/** @param {Run} run @param {unknown} value */
function downcased (run, value) {
  const text = textOf(run, value)
  afford(run, text.length)
  spend(run, 'allocation', downcasedLength(text))
  return text.toLowerCase()
}

/** @param {Run} run @param {unknown} value */
function capitalized (run, value) {
  const text = textOf(run, value)
  afford(run, text.length)
  const first = text.slice(0, unitsAt(text, 0))
  const rest = text.slice(first.length)
  spend(run, 'allocation', upcasedLength(first) + downcasedLength(rest))
  return first.toUpperCase() + rest.toLowerCase()
}

/** @param {string} letter */
function isSpace (letter) {
  return letter.trim() === ''
}

/** @param {string} text */
function startOfContent (text) {
  let at = 0
  while (at < text.length && isSpace(text[at])) at += 1
  return at
}

/** @param {string} text @param {number} start */
function endOfContent (text, start) {
  let at = text.length
  while (at > start && isSpace(text[at - 1])) at -= 1
  return at
}

/** @param {Run} run @param {unknown} value */
function stripped (run, value) {
  const text = textOf(run, value)
  const start = startOfContent(text)
  const end = endOfContent(text, start)
  spend(run, 'allocation', end - start)
  return text.slice(start, end)
}

/** @param {Run} run @param {unknown} value @param {unknown} found */
function removed (run, value, found) {
  return replaced(run, value, found, '')
}

/** @param {string} text @param {number} from @param {number} length */
function spanOf (text, from, length) {
  const first = from < 0 ? codePoints(text) + from : from
  if (first < 0 || length < 1) return { start: 0, end: 0 }
  return { start: unitsOf(text, first), end: unitsOf(text, first + length) }
}

/** @param {Run} run @param {unknown} value @param {unknown} from @param {unknown} [length] */
function sliced (run, value, from, length = 1) {
  const text = textOf(run, value)
  const { start, end } = spanOf(text, Math.floor(numberOf(from)), Math.floor(numberOf(length)))
  spend(run, 'allocation', end - start)
  return text.slice(start, end)
}

/** @param {Run} run @param {string} text */
function charactersOf (run, text) {
  spend(run, 'allocation', codePoints(text) + text.length)
  return Array.from(text)
}

/** @param {Run} run @param {string} text @param {string} separator */
function partsOf (run, text, separator) {
  const between = occurrences(text, separator)
  spend(run, 'allocation', between + 1 + text.length - between * separator.length)
  return text.split(separator)
}

/** @param {Run} run @param {unknown} value @param {unknown} between */
function splitText (run, value, between) {
  const text = textOf(run, value)
  const separator = textOf(run, between)
  if (text === '') return []
  return separator === '' ? charactersOf(run, text) : partsOf(run, text, separator)
}

/** @param {string} text @param {number} most @returns {Generator<string, boolean, undefined>} */
function * wordsOf (text, most) {
  let count = 0
  for (const found of text.matchAll(/\S+/g)) {
    if (count === most) return true
    yield (count === 0 ? '' : ' ') + found[0]
    count += 1
  }
  return false
}

/** @param {string} text @param {number} most */
function measuredWords (text, most) {
  const words = wordsOf(text, most)
  let length = 0
  let next = words.next()
  for (; next.done !== true; next = words.next()) length += next.value.length
  return { length, cut: next.value }
}

/** @param {Run} run @param {unknown} value @param {unknown} count @param {unknown} [end] */
function truncatedWords (run, value, count, end = '...') {
  const text = textOf(run, value)
  const most = Math.max(1, Math.floor(numberOf(count)))
  const { length, cut } = measuredWords(text, most)
  const ending = cut ? textOf(run, end) : ''
  spend(run, 'allocation', length + ending.length)
  let made = ''
  for (const word of wordsOf(text, most)) made += word
  return made + ending
}

/** @param {string} text */
function wellFormed (text) {
  return text.replace(/[\ud800-\udfff]/gu, '\ufffd')
}

/** @param {string} letter */
function isHalfPair (letter) {
  return letter.length === 1 && letter >= '\ud800' && letter <= '\udfff'
}

/** @param {string} text */
function encodedLength (text) {
  let length = 0
  for (const letter of text) length += encodeURIComponent(isHalfPair(letter) ? '\ufffd' : letter).length
  return length
}

/** @param {Run} run @param {unknown} value */
function urlEncoded (run, value) {
  const text = textOf(run, value)
  afford(run, text.length)
  spend(run, 'allocation', encodedLength(text))
  return encodeURIComponent(wellFormed(text))
}

// LIQUID.FILTER-3
/** @param {Run} _run @param {unknown} value @param {unknown} other */
function added (_run, value, other) {
  return numberOf(value) + numberOf(other)
}

/** @param {Run} _run @param {unknown} value @param {unknown} other */
function subtracted (_run, value, other) {
  return numberOf(value) - numberOf(other)
}

/** @param {Run} _run @param {unknown} value @param {unknown} other */
function multiplied (_run, value, other) {
  return numberOf(value) * numberOf(other)
}

/** @param {number} left @param {number} right */
function isFlooredPastZero (left, right) {
  const rest = left % right
  return rest !== 0 && (rest < 0) !== (right < 0)
}

/** @param {number} left @param {number} right */
function quotientOf (left, right) {
  if (!Number.isInteger(left) || !Number.isInteger(right)) return left / right
  const towardZero = Math.round((left - left % right) / right)
  return isFlooredPastZero(left, right) ? towardZero - 1 : towardZero
}

/** @param {number} left @param {number} right */
function remainderOf (left, right) {
  return isFlooredPastZero(left, right) ? left % right + right : left % right
}

/** @param {Run} _run @param {unknown} value @param {unknown} other */
function divided (_run, value, other) {
  const by = numberOf(other)
  return by === 0 ? null : quotientOf(numberOf(value), by)
}

/** @param {Run} _run @param {unknown} value @param {unknown} other */
function moduloOf (_run, value, other) {
  const by = numberOf(other)
  return by === 0 ? null : remainderOf(numberOf(value), by)
}

/** @param {string} digits @param {number} kept @param {number} decimals */
function cutAndRounded (digits, kept, decimals) {
  const head = BigInt('0' + digits.slice(0, kept))
  const up = BigInt(digits[kept] >= '5' ? 1 : 0)
  return Number(String(head + up) + 'e' + String(-decimals))
}

/** @param {number} number @param {number} decimals */
function roundedTo (number, decimals) {
  if (!Number.isFinite(number)) return number
  const [mantissa, exponent] = Math.abs(number).toExponential().split('e')
  const digits = mantissa.replace('.', '')
  const kept = Number(exponent) + 1 + decimals
  if (kept >= digits.length) return number
  const magnitude = kept < 0 ? 0 : cutAndRounded(digits, kept, decimals)
  return number < 0 && magnitude !== 0 ? -magnitude : magnitude
}

/** @param {Run} _run @param {unknown} value @param {unknown} [decimals] */
function rounded (_run, value, decimals) {
  return roundedTo(numberOf(value), Math.floor(numberOf(decimals)))
}

/** @param {Run} _run @param {unknown} value */
function floored (_run, value) {
  return Math.floor(numberOf(value))
}

/** @param {Run} _run @param {unknown} value */
function ceiled (_run, value) {
  return Math.ceil(numberOf(value))
}

/** @param {Run} _run @param {unknown} value */
function absolute (_run, value) {
  return Math.abs(numberOf(value))
}

/** @param {Run} _run @param {unknown} value @param {unknown} other */
function atLeast (_run, value, other) {
  return Math.max(numberOf(value), numberOf(other))
}

/** @param {Run} _run @param {unknown} value @param {unknown} other */
function atMost (_run, value, other) {
  return Math.min(numberOf(value), numberOf(other))
}

// LIQUID.FILTER-4
/** @param {Run} run @param {unknown} value */
function reversedList (run, value) {
  const list = listOf(value)
  spend(run, 'fuel', list.length)
  spend(run, 'allocation', list.length)
  return list.slice().reverse()
}

/** @param {Run} _run @param {unknown} value */
function sizeOf (_run, value) {
  if (Array.isArray(value)) return value.length
  return typeof value === 'string' ? codePoints(value) : 0
}

/** @param {Run} run @param {unknown[]} list @param {number} at */
function itemRead (run, list, at) {
  if (list.length === 0) return null
  spend(run, 'fuel', 1)
  return present(list[at])
}

/** @param {Run} run @param {unknown} value */
function lastOf (run, value) {
  const list = listOf(value)
  return itemRead(run, list, list.length - 1)
}

/** @param {Run} run @param {unknown} item */
function itemText (run, item) {
  if (!Array.isArray(item)) return spent(run, scalarText(item))
  spend(run, 'depth', 1)
  const text = textOf(run, item)
  run.left.depth += 1
  return text
}

/** @param {Run} run @param {unknown} value @param {unknown} [between] */
function joined (run, value, between = ' ') {
  const list = listOf(value)
  const separator = textOf(run, between)
  let text = ''
  for (let at = 0; at < list.length; at++) {
    spend(run, 'fuel', 1)
    if (at > 0) text += spent(run, separator)
    text += itemText(run, list[at])
  }
  return text
}

/** @param {Run} run @param {unknown} key */
function keyOf (run, key) {
  return typeof key === 'number' ? key : textOf(run, key)
}

/** @param {unknown} value */
function rankOf (value) {
  if (typeof value === 'number' && !Number.isNaN(value)) return 0
  return typeof value === 'string' ? 1 : 2
}

/** @param {unknown} left @param {unknown} right */
function order (left, right) {
  return rankOf(left) - rankOf(right) || compare(left, right) || 0
}

/** @param {Run} run @param {unknown} value @param {unknown} [key] */
function sorted (run, value, key) {
  const list = listOf(value)
  spend(run, 'fuel', list.length === 0 ? 0 : list.length * list.length.toString(2).length)
  spend(run, 'allocation', list.length)
  const name = key === undefined ? undefined : keyOf(run, key)
  return list
    .map(item => ({ item, by: name === undefined ? item : member(run, item, name) }))
    .sort((left, right) => order(left.by, right.by))
    .map(entry => entry.item)
}

/** @param {Run} run @param {unknown} value */
function firstOf (run, value) {
  return itemRead(run, listOf(value), 0)
}

/** @param {Set<unknown>} seen @param {unknown} item */
function repeats (seen, item) {
  if (!equals(item, item)) return false
  if (seen.has(item)) return true
  seen.add(item)
  return false
}

/** @param {Run} run @param {unknown[]} list @param {(item: unknown) => boolean} keeps */
function keptOf (run, list, keeps) {
  spend(run, 'fuel', list.length)
  const kept = []
  for (let at = 0; at < list.length; at++) {
    const item = present(list[at])
    if (!keeps(item)) continue
    spend(run, 'allocation', 1)
    kept.push(item)
  }
  return kept
}

/** @param {Run} run @param {unknown} value */
function uniqueList (run, value) {
  const seen = new Set()
  return keptOf(run, listOf(value), item => !repeats(seen, item))
}

/** @param {Run} run @param {unknown} value @param {unknown} key */
function mapped (run, value, key) {
  const list = listOf(value)
  const name = keyOf(run, key)
  spend(run, 'fuel', list.length)
  spend(run, 'allocation', list.length)
  const members = []
  for (let at = 0; at < list.length; at++) members.push(member(run, list[at], name))
  return members
}

/** @param {Run} run @param {unknown} value @param {unknown} key @param {unknown} [wanted] */
function filteredBy (run, value, key, wanted) {
  const name = keyOf(run, key)
  const matches = wanted === undefined ? truthy : (/** @type {unknown} */ found) => equals(found, wanted)
  return keptOf(run, listOf(value), item => matches(member(run, item, name)))
}

// LIQUID.FILTER-5
/** @param {unknown} value */
function isMissing (value) {
  if (Array.isArray(value)) return value.length === 0
  return value === false || value === '' || present(value) === null
}

/** @param {Run} _run @param {unknown} value @param {unknown} fallback @param {unknown} [allowFalse] */
function defaulted (_run, value, fallback, allowFalse) {
  if (value === false && allowFalse === true) return value
  return isMissing(value) ? fallback : value
}

// LIQUID.FILTER-6
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'
]

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const DAYS_BEFORE_MONTH = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]

/** @param {number} milliseconds */
function momentAt (milliseconds) {
  const moment = new Date(Math.floor(milliseconds))
  return Number.isNaN(moment.getTime()) ? null : moment
}

/** @param {string} text */
function isoMoment (text) {
  const found = /^(\d{4})-(\d\d)-(\d\d)(?:T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:[.,]\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3])(?::?[0-5]\d)?)?)?$/.exec(text)
  if (found === null) return null
  const [year, month, day, hour, minute, second] = found.slice(1).map(part => Number(part ?? 0))
  const moment = new Date(0)
  moment.setUTCFullYear(year, month - 1, day)
  moment.setUTCHours(hour, minute, second)
  return moment.getUTCMonth() === month - 1 && moment.getUTCDate() === day ? moment : null
}

/** @param {object} value */
function momentOfDate (value) {
  try {
    return momentAt(Date.prototype.getTime.call(value))
  } catch {
    return null
  }
}

/** @param {unknown} value */
function momentOf (value) {
  if (value === 'now' || value === 'today') return new Date()
  if (typeof value === 'string') return isoMoment(value)
  if (typeof value === 'number') return momentAt(value * 1000)
  return isObject(value) ? momentOfDate(value) : null
}

/** @param {number} year */
function isLeapYear (year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}

/** @param {Date} moment */
function dayOfYear (moment) {
  const month = moment.getUTCMonth()
  const leapDay = month > 1 && isLeapYear(moment.getUTCFullYear()) ? 1 : 0
  return DAYS_BEFORE_MONTH[month] + leapDay + moment.getUTCDate()
}

/** @param {number} value @param {number} width @param {string} filling */
function padded (value, width, filling) {
  const digits = String(Math.abs(value)).padStart(width, filling)
  return value < 0 ? '-' + digits : digits
}

/** @param {Date} moment @param {string} letter @returns {[number, number, string?] | null} */
function dateNumber (moment, letter) {
  switch (letter) {
    case 'Y': return [moment.getUTCFullYear(), 4]
    case 'y': return [Math.abs(moment.getUTCFullYear() % 100), 2]
    case 'm': return [moment.getUTCMonth() + 1, 2]
    case 'd': return [moment.getUTCDate(), 2]
    case 'e': return [moment.getUTCDate(), 2, ' ']
    case 'j': return [dayOfYear(moment), 3]
    case 'H': return [moment.getUTCHours(), 2]
    case 'I': return [moment.getUTCHours() % 12 || 12, 2]
    case 'M': return [moment.getUTCMinutes(), 2]
    case 'S': return [moment.getUTCSeconds(), 2]
    default: return null
  }
}

/** @param {Date} moment @param {string} letter */
function dateWord (moment, letter) {
  switch (letter) {
    case 'A': return DAY_NAMES[moment.getUTCDay()]
    case 'a': return DAY_NAMES[moment.getUTCDay()].slice(0, 3)
    case 'B': return MONTH_NAMES[moment.getUTCMonth()]
    case 'b': return MONTH_NAMES[moment.getUTCMonth()].slice(0, 3)
    case 'p': return moment.getUTCHours() < 12 ? 'AM' : 'PM'
    default: return letter
  }
}

/** @param {Date} moment @param {string} flag @param {string} letter */
function directive (moment, flag, letter) {
  const number = dateNumber(moment, letter)
  if (number === null) return dateWord(moment, letter)
  const [value, width, filling = '0'] = number
  return flag === '-' ? String(value) : padded(value, width, filling)
}

/** @param {Run} run @param {Date} moment @param {string} format */
function writtenDate (run, moment, format) {
  const directives = /%(-?)([YymdejHIMSpAaBb%])/g
  let length = format.length
  for (const [found, flag, letter] of format.matchAll(directives)) length += directive(moment, flag, letter).length - found.length
  spend(run, 'allocation', length)
  return format.replace(directives, (_found, flag, letter) => directive(moment, flag, letter))
}

/** @param {Run} run @param {unknown} value @param {string} format */
function dated (run, value, format) {
  const moment = momentOf(value)
  return moment === null ? value : writtenDate(run, moment, format)
}
