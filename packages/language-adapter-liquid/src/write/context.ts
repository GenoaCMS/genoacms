export type Sink =
  | { kind: 'nodes', parent: string }
  | { kind: 'text', variable: string }

export interface Writing {
  formattable: ReadonlyMap<string, string>
  read: Set<string>
  count: number
}

export interface At { writing: Writing, sink: Sink, forloop?: string }

export const fresh = ({ writing }: At, prefix: string): string => {
  writing.count += 1
  return `${prefix}${writing.count}`
}

export type WriteChild<Child> = (child: Child, at: At) => string[]

export const writeAll = <Child>(children: Child[], at: At, writeChild: WriteChild<Child>): string[] =>
  children.flatMap(child => writeChild(child, at))
