import { SCRIPT_SCHEMES } from '../rules.js'
import type { Case, Choice, Content, Loop } from '../tree.js'

type Starts = ReadonlySet<string>

interface Address { open: Starts, continued: Starts, broken: Starts, isScript: boolean }

const NONE: Starts = new Set()

const LONGEST_SCHEME = Math.max(...SCRIPT_SCHEMES.map(scheme => scheme.length))

// LIQUID.OUTPUT-4
const isIgnored = (code: number): boolean => code <= 0x20 || (code >= 0x7f && code <= 0xa0)

const significantStart = (text: string): string => {
  let start = ''
  for (let at = 0; at < text.length && start.length < LONGEST_SCHEME; at += 1) {
    if (!isIgnored(text.charCodeAt(at))) start += text[at].toLowerCase()
  }
  return start
}

const allOf = (...starts: Starts[]): Starts => new Set(starts.flatMap(each => [...each]))

const startingWith = (start: string): Address =>
  ({ open: new Set([start]), continued: NONE, broken: NONE, isScript: false })

const either = (addresses: Address[]): Address => ({
  open: allOf(...addresses.map(address => address.open)),
  continued: allOf(...addresses.map(address => address.continued)),
  broken: allOf(...addresses.map(address => address.broken)),
  isScript: addresses.some(address => address.isScript)
})

const afterText = (address: Address, text: string): Address => {
  const written = significantStart(text)
  const starts = [...address.open].map(start => (start + written).slice(0, LONGEST_SCHEME))
  return {
    ...address,
    open: new Set(starts.filter(start => SCRIPT_SCHEMES.some(scheme => scheme.startsWith(start)))),
    isScript: address.isScript || starts.some(start => SCRIPT_SCHEMES.some(scheme => start.startsWith(scheme)))
  }
}

const afterChoice = (address: Address, { branches }: Choice<Content>): Address => {
  const taken = branches.map(branch => afterContents(address, branch.children))
  const hasElse = branches.some(branch => branch.condition === undefined)
  return either(hasElse ? taken : [address, ...taken])
}

// LIQUID.TEMPLATE-1
const afterWhens = (address: Address, { branches }: Case<Content>): Address[] =>
  branches.reduce<Address[]>((matched, { children }) =>
    [either([...matched, afterContents(either([address, ...matched]), children)])], [])

const turnsFrom = (loop: Loop, start: string): Address => {
  const reached = new Set<string>()
  const left = new Set<string>()
  let isScript = false
  const pending = [start]
  for (const from of pending) {
    const turn = afterContents(startingWith(from), loop.children)
    for (const next of allOf(turn.open, turn.continued)) {
      if (!reached.has(next) && next !== start) pending.push(next)
      reached.add(next)
    }
    for (const last of turn.broken) left.add(last)
    isScript ||= turn.isScript
  }
  return { open: allOf(reached, left), continued: NONE, broken: NONE, isScript }
}

const KNOWN_TURNS = new WeakMap<Loop, Map<string, Address>>()

const knownTurnsFrom = (loop: Loop, start: string): Address => {
  const known = KNOWN_TURNS.get(loop) ?? new Map<string, Address>()
  KNOWN_TURNS.set(loop, known)
  const turns = known.get(start) ?? turnsFrom(loop, start)
  known.set(start, turns)
  return turns
}

const afterTurns = (address: Address, loop: Loop): Address[] =>
  [...address.open].map(start => knownTurnsFrom(loop, start))

const afterContent = (address: Address, content: Content): Address => {
  switch (content.kind) {
    case 'text': return afterText(address, content.text)
    case 'output': return { ...address, open: NONE }
    case 'break': return { ...address, open: NONE, broken: allOf(address.broken, address.open) }
    case 'continue': return { ...address, open: NONE, continued: allOf(address.continued, address.open) }
    case 'choice': return afterChoice(address, content)
    case 'case': return either([...afterWhens(address, content), afterContents(address, content.otherwise)])
    case 'loop': return either([...afterTurns(address, content), afterContents(address, content.otherwise)])
    default: return address
  }
}

const afterContents = (address: Address, contents: Content[]): Address =>
  contents.reduce(afterContent, address)

export const writesScriptAddress = (value: Content[]): boolean =>
  afterContents(startingWith(''), value).isScript
