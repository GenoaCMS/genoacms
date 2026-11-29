import { memoryLogging } from '../memory.js'

const READ_TIMEOUT_MS = 50

const READ_BACK = 'LOGS-2: a written record reads back member for member'
const RESOLVES_STORED = 'LOGS-2: write resolves only once the record is stored'
const WHOLE = 'LOGS-2: a record of 64 KiB is stored whole'
const INTACT = 'LOGS-2: the payload is kept intact'

const withoutEmptyObjects = (value) => {
  if (Array.isArray(value)) return value.map(withoutEmptyObjects)
  if (value === null || typeof value !== 'object') return value
  const kept = Object.entries(value)
    .filter(([, member]) => !(member !== null && typeof member === 'object' && !Array.isArray(member) && Object.keys(member).length === 0))
    .map(([key, member]) => [key, withoutEmptyObjects(member)])
  return Object.fromEntries(kept)
}

const numbersAsStrings = (value) => {
  if (typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map(numbersAsStrings)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, member]) => [key, numbersAsStrings(member)]))
}

/** A memory logging service whose `write` stores what `transform` makes of each record. */
function storing (transform) {
  const { adapter, readBack } = memoryLogging()
  return {
    adapter: { write: async (record) => { const kept = transform(record); if (kept !== undefined) await adapter.write(kept) } },
    readBack
  }
}

/** One adapter per suite test, each violating exactly the assertions of the tests it names (CONF-2). */
const MUTANTS = {
  'resolves and stores nothing': {
    tests: [READ_BACK, RESOLVES_STORED, WHOLE, INTACT],
    logging: () => storing(() => undefined)
  },
  'drops the labels': {
    tests: [READ_BACK, WHOLE],
    logging: () => storing(({ labels, ...rest }) => rest)
  },
  'cuts records over 32 KiB': {
    tests: [WHOLE],
    logging: () => storing(record => JSON.stringify(record).length > 32_768 ? { ...record, payload: {} } : record)
  },
  'drops empty objects from the payload': {
    tests: [INTACT],
    logging: () => storing(record => ({ ...record, payload: withoutEmptyObjects(record.payload) }))
  },
  'stores the numbers of the payload as strings': {
    tests: [READ_BACK, WHOLE, INTACT],
    logging: () => storing(record => ({ ...record, payload: numbersAsStrings(record.payload) }))
  }
}

const correct = () => memoryLogging()

export { MUTANTS, READ_TIMEOUT_MS, correct }
