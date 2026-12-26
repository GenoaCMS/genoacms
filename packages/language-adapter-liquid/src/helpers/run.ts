export interface Dom {
  element: (tag: string) => Element
  text: (value: string) => Text
  fragment: () => DocumentFragment
}

export type Guard = 'fuel' | 'depth' | 'allocation'

export type Ceilings = Record<Guard, number>

type Exhausted = Error & { guard: Guard, limit: number }

export interface Run {
  dom: Dom
  limits: Ceilings
  left: Ceilings
  tools: Element
  root: DocumentFragment
  made: Set<Node>
  children: Map<unknown, Node[]>
}

export function begin (dom: Dom, limits: Ceilings): Run {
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
export function requireCeilings (limits: Ceilings): void {
  for (const limit of [limits.fuel, limits.depth, limits.allocation]) {
    if (!Number.isFinite(limit) || limit <= 0) {
      throw Object.assign(new Error('A ceiling must be a positive number.'), { name: 'GuardBudgetInvalid' })
    }
  }
}

export function exhausted (run: Run, guard: Guard): Exhausted {
  const limit = run.limits[guard]
  return Object.assign(new Error('The ' + guard + ' ceiling of ' + limit + ' is spent.'), { name: 'GuardExhausted', guard, limit })
}

export function spend (run: Run, guard: Guard, amount: number): void {
  if (amount > run.left[guard]) throw exhausted(run, guard)
  run.left[guard] -= amount
}

export function afford (run: Run, length: number): void {
  if (length > run.left.allocation) throw exhausted(run, 'allocation')
}

export function spent (run: Run, text: string): string {
  spend(run, 'allocation', text.length)
  return text
}
