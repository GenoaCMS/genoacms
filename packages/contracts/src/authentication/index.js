const REJECTION_REASONS = new Set(['credentials', 'disabled', 'second-factor-required'])

/**
 * True for a Rejection with a valid RejectionReason, false otherwise (AUTHN-2).
 *
 * @param {unknown} result
 * @returns {result is import('./types.d.ts').Rejection}
 */
function isRejection (result) {
  return typeof result === 'object' &&
    result !== null &&
    REJECTION_REASONS.has(/** @type {{ rejected?: unknown }} */ (result).rejected)
}

export { isRejection }
