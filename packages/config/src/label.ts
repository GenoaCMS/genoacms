const LABEL_MAX_LENGTH = 64
const LINE_BREAK = /[\n\r\u2028\u2029]/

/** What a label that is no label is told (CONFIG.LOADER-24). */
const LABEL_RULE = `must be 1 to ${LABEL_MAX_LENGTH} characters on one line, without surrounding whitespace`

/** Whether `value` names something on one line: a provider, or a passkey (CONFIG.LOADER-24). */
const isLabel = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && [...value].length <= LABEL_MAX_LENGTH && !LINE_BREAK.test(value) && value.trim() === value

export { isLabel, LABEL_RULE }
