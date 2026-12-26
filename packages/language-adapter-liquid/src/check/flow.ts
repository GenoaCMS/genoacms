import { argumentsOf, type Content, type Expression, type Lookup, type Loop } from '../tree.js'
import { loopNaming, walkTemplate, type Scope } from './walk.js'

export interface Domain<Fact> {
  key: (fact: Fact) => string
  member: (fact: Fact, members: Expression[]) => Fact | undefined
  filter: (fact: Fact, filter: string) => Fact | undefined
  argument: (fact: Fact) => Fact | undefined
  capture: (fact: Fact) => Fact | undefined
}

type Step<Fact> = (fact: Fact) => Fact | undefined

interface Slot<Fact> {
  facts: Map<string, Fact>
  feeds: Array<{ to: Slot<Fact>, step: Step<Fact> }>
}

export type FactsOf<Fact> = (lookup: Lookup, scope: Scope) => Fact[]

const emptySlot = <Fact>(): Slot<Fact> => ({ facts: new Map(), feeds: [] })

class Graph<Fact> {
  private readonly globals = new Map<string, Slot<Fact>>()
  private readonly locals = new Map<Loop, Slot<Fact>>()

  constructor (private readonly domain: Domain<Fact>, private readonly seeds: ReadonlyMap<string, Fact>) {}

  slotOf (name: string, scope: Pick<Scope, 'loops'>): Slot<Fact> {
    const loop = loopNaming(scope, name)
    return loop === undefined ? this.global(name) : this.local(loop)
  }

  local (loop: Loop): Slot<Fact> {
    const slot = this.locals.get(loop) ?? emptySlot<Fact>()
    this.locals.set(loop, slot)
    return slot
  }

  private global (name: string): Slot<Fact> {
    const known = this.globals.get(name)
    if (known !== undefined) return known
    const slot = emptySlot<Fact>()
    const seed = this.seeds.get(name)
    if (seed !== undefined) slot.facts.set(this.domain.key(seed), seed)
    this.globals.set(name, slot)
    return slot
  }

  link (from: Slot<Fact>, to: Slot<Fact>, step: Step<Fact>): void {
    from.feeds.push({ to, step })
    this.spread([...from.facts.values()].map(fact => ({ to, fact: step(fact) })))
  }

  private spread (pending: Array<{ to: Slot<Fact>, fact: Fact | undefined }>): void {
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      const { to, fact } = next
      if (fact === undefined || to.facts.has(this.domain.key(fact))) continue
      to.facts.set(this.domain.key(fact), fact)
      for (const feed of to.feeds) pending.push({ to: feed.to, fact: feed.step(fact) })
    }
  }
}

const inTurn = <Fact>(first: Step<Fact>, ...rest: Array<Step<Fact>>): Step<Fact> =>
  fact => rest.reduce((carried, step) => carried === undefined ? undefined : step(carried), first(fact))

const linkLookup = <Fact>(
  graph: Graph<Fact>, domain: Domain<Fact>, expression: Expression, scope: Scope,
  to: Slot<Fact>, ...steps: Array<Step<Fact>>
): void => {
  if (expression.kind !== 'lookup') return
  const member: Step<Fact> = fact => domain.member(fact, expression.members)
  graph.link(graph.slotOf(expression.name, scope), to, inTurn(member, ...steps))
}

const connect = <Fact>(template: Content[], domain: Domain<Fact>, graph: Graph<Fact>): void => {
  walkTemplate(template, {
    assign: ({ name, value }, scope) => {
      const target = graph.slotOf(name, scope)
      const filters = value.filters.map(filter => (fact: Fact) => domain.filter(fact, filter.name))
      linkLookup(graph, domain, value.expression, scope, target, ...filters)
      for (const filter of value.filters) {
        for (const argument of argumentsOf(filter)) {
          linkLookup(graph, domain, argument, scope, target, domain.argument)
        }
      }
    },
    output: ({ value }, scope) => {
      if (scope.capture === undefined) return
      const target = graph.slotOf(scope.capture.name, scope.capture)
      const filters = value.filters.map(filter => (fact: Fact) => domain.filter(fact, filter.name))
      linkLookup(graph, domain, value.expression, scope, target, ...filters, domain.capture)
      for (const filter of value.filters) {
        for (const argument of argumentsOf(filter)) {
          linkLookup(graph, domain, argument, scope, target, domain.argument, domain.capture)
        }
      }
    },
    loop: (loop, scope) => {
      if ('kind' in loop.items) linkLookup(graph, domain, loop.items, scope, graph.local(loop))
    }
  })
}

export const flowOf = <Fact>(
  template: Content[], domain: Domain<Fact>, seeds: ReadonlyMap<string, Fact>
): FactsOf<Fact> => {
  const graph = new Graph(domain, seeds)
  connect(template, domain, graph)
  return (lookup, scope) => [...graph.slotOf(lookup.name, scope).facts.values()]
    .map(fact => domain.member(fact, lookup.members))
    .filter(fact => fact !== undefined)
}
