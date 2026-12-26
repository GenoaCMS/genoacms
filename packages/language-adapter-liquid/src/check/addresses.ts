import { SCRIPT_SCHEMES } from '../rules.js'
import type { Case, Choice, Content, Loop } from '../tree.js'

interface Address { open: ReadonlySet<string>, isScript: boolean }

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

const startingWith = (start: string): Address => ({ open: new Set([start]), isScript: false })

const either = (addresses: Address[]): Address => ({
  open: new Set(addresses.flatMap(address => [...address.open])),
  isScript: addresses.some(address => address.isScript)
})

const afterText = ({ open, isScript }: Address, text: string): Address => {
  const written = significantStart(text)
  const starts = [...open].map(start => (start + written).slice(0, LONGEST_SCHEME))
  return {
    open: new Set(starts.filter(start => SCRIPT_SCHEMES.some(scheme => scheme.startsWith(start)))),
    isScript: isScript || starts.some(start => SCRIPT_SCHEMES.some(scheme => start.startsWith(scheme)))
  }
}

const afterChoice = (address: Address, { branches }: Choice<Content>): Address => {
  const taken = branches.map(branch => afterContents(address, branch.children))
  const hasElse = branches.some(branch => branch.condition === undefined)
  return either(hasElse ? taken : [address, ...taken])
}

// LIQUID.TEMPLATE-1
const afterWhens = (address: Address, { branches }: Case<Content>): Address =>
  branches.reduce((reached, { children }) => either([reached, afterContents(reached, children)]), address)

const turnsFrom = (loop: Loop, start: string): Address => {
  const reached = new Set([start])
  let isScript = false
  for (const from of reached) {
    const turn = afterContents(startingWith(from), loop.children)
    for (const next of turn.open) reached.add(next)
    isScript ||= turn.isScript
  }
  return { open: reached, isScript }
}

const KNOWN_TURNS = new WeakMap<Loop, Map<string, Address>>()

const knownTurnsFrom = (loop: Loop, start: string): Address => {
  const known = KNOWN_TURNS.get(loop) ?? new Map<string, Address>()
  KNOWN_TURNS.set(loop, known)
  const turns = known.get(start) ?? turnsFrom(loop, start)
  known.set(start, turns)
  return turns
}

const afterTurns = (address: Address, loop: Loop): Address =>
  either([address, ...[...address.open].map(start => knownTurnsFrom(loop, start))])

const afterContent = (address: Address, content: Content): Address => {
  switch (content.kind) {
    case 'text': return afterText(address, content.text)
    case 'output': return { ...address, open: new Set() }
    case 'choice': return afterChoice(address, content)
    case 'case': return either([afterWhens(address, content), afterContents(address, content.otherwise)])
    case 'loop': return either([afterTurns(address, content), afterContents(address, content.otherwise)])
    default: return address
  }
}

const afterContents = (address: Address, contents: Content[]): Address =>
  contents.reduce(afterContent, address)

export const writesScriptAddress = (value: Content[]): boolean =>
  afterContents(startingWith(''), value).isScript
