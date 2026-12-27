/** COMPONENTS.COMPOSITION-16, COMPONENTS.COMPOSITION-22: the picker's selection merged into a list without moving what stays selected. */
function mergeOrderedSelection<T> (
  existing: readonly T[],
  selected: readonly T[],
  keyOf: (item: T) => string,
  isManaged: (item: T) => boolean = () => true
): T[] {
  const selectedKeys = new Set(selected.map(keyOf))
  const kept = existing.filter(item => !isManaged(item) || selectedKeys.has(keyOf(item)))
  const held = new Set(kept.map(keyOf))
  const appended = selected.filter(item => {
    const key = keyOf(item)
    if (held.has(key)) return false
    held.add(key)
    return true
  })
  return [...kept, ...appended]
}

export { mergeOrderedSelection }
