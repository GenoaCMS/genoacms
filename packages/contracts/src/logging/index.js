/** LOGS-2 */
const MAX_RECORD_BYTES = 65_536

/**
 * LOGS-2
 *
 * @param {import('./index.d.ts').LogRecord} record
 * @returns {number}
 */
function recordBytes (record) {
  return Buffer.byteLength(JSON.stringify(record), 'utf8')
}

export { MAX_RECORD_BYTES, recordBytes }
