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
  return text.split(from).join(to)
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
  const most = Math.floor(numberOf(count))
  if (codePoints(text) <= most) return spent(run, text)
  const ending = textOf(run, end)
  const kept = unitsOf(text, Math.max(0, most - codePoints(ending)))
  spend(run, 'allocation', kept + ending.length)
  return text.slice(0, kept) + ending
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

/** @param {Run} _run @param {unknown} value */
function lastOf (_run, value) {
  const list = listOf(value)
  return present(list[list.length - 1])
}

/** @param {Run} run @param {unknown} item */
function itemText (run, item) {
  if (!Array.isArray(item)) return scalarText(item)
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
    const before = at === 0 ? '' : separator
    const item = itemText(run, list[at])
    afford(run, text.length + before.length + item.length)
    text += before + item
  }
  return spent(run, text)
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
  const name = key === undefined ? undefined : textOf(run, key)
  return list
    .map(item => ({ item, by: name === undefined ? item : member(run, item, name) }))
    .sort((left, right) => order(left.by, right.by))
    .map(entry => entry.item)
}
