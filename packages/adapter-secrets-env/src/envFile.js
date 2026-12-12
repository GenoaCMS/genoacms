/**
 * Reading and writing the subset of `.env` syntax this emulator supports.
 *
 * Parser and serializer are a matched pair and are tested for round-trip agreement. That matters
 * more here than breadth of syntax support: a value that does not survive a write followed by a
 * read is a corrupted secret, and a corrupted signing key fails in a way that looks like tampering
 * rather than like a bug.
 *
 * **Supported:** `KEY=value`, `export KEY=value`, single and double quoted values, `#` comments and
 * blank lines (both preserved on rewrite).
 * **Not supported:** values spanning multiple lines. Nothing GenoaCMS stores needs them — keys and
 * secrets are base64 — and supporting them would make line-oriented rewriting unsound.
 */

import { assertValidSecretKey } from '@genoacms/contracts/secrets'

const ENTRY_PATTERN = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/

/**
 * @param {string} raw
 * @returns {string}
 */
function parseValue (raw) {
    const trimmed = raw.trim()
    if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
        // Single pass, left to right. Chained replaces would re-examine a backslash they had just
        // produced: `\\n` (an escaped backslash followed by the letter n) would unescape to a
        // backslash, which the next pass would then read as the start of `\n` and turn into a
        // newline. A corrupted secret fails looking like tampering rather than like a bug.
        return trimmed.slice(1, -1).replace(/\\(.)/g, (_, character) => character === 'n' ? '\n' : character)
    }
    if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
        return trimmed.slice(1, -1)
    }
    // An unquoted value ends at an inline comment, which must be preceded by whitespace so that a
    // '#' inside a value is not mistaken for one.
    return trimmed.replace(/\s+#.*$/, '').trim()
}

/**
 * @param {string} value
 * @returns {string}
 */
function serializeValue (value) {
    const needsQuoting = value === '' ||
        value !== value.trim() ||
        /["'#\n\\]/.test(value)
    if (!needsQuoting) return value
    const escaped = value
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\n/g, '\\n')
    return `"${escaped}"`
}

/**
 * @param {string} line
 * @returns {string | null}
 */
function readEntryKey (line) {
    const match = ENTRY_PATTERN.exec(line)
    return match ? match[1] : null
}

/**
 * @param {string} content
 * @returns {Map<string, string>}
 */
function parseEntries (content) {
    const entries = new Map()
    for (const line of splitLines(content)) {
        const match = ENTRY_PATTERN.exec(line)
        if (match) entries.set(match[1], parseValue(match[2]))
    }
    return entries
}

/**
 * Normalizes line endings and strips a leading byte-order mark before splitting.
 *
 * Both matter more than they look. A CRLF file left unnormalized parses as **no entries at all**,
 * because the trailing `\r` defeats the entry pattern — and an empty parse is indistinguishable
 * from "no secret configured", which is the reading that makes a caller generate a fresh key
 * instead of failing. A file authored on Windows would silently fork the trust anchor.
 *
 * Rewriting a file normalizes it to LF, which is deliberate.
 *
 * @param {string} content
 * @returns {string[]}
 */
function splitLines (content) {
    const normalized = content
        .replace(/^﻿/, '')
        .replace(/\r\n?/g, '\n')
    if (normalized === '') return []
    return normalized.replace(/\n$/, '').split('\n')
}

/**
 * @param {string[]} lines
 * @returns {string}
 */
function joinLines (lines) {
    if (lines.length === 0) return ''
    return `${lines.join('\n')}\n`
}

/**
 * Replaces the first entry of the key in place and drops its later ones, so surrounding comments and
 * ordering survive a rewrite and the written value is the one read back.
 *
 * @param {string} content
 * @param {string} key
 * @param {string} value
 * @returns {string}
 */
function upsertEntry (content, key, value) {
    assertValidSecretKey(key)
    const entry = `${key}=${serializeValue(value)}`
    const lines = splitLines(content)
    const index = lines.findIndex(line => readEntryKey(line) === key)
    if (index === -1) return joinLines([...lines, entry])
    const later = lines.slice(index + 1).filter(line => readEntryKey(line) !== key)
    return joinLines([...lines.slice(0, index), entry, ...later])
}

/**
 * @param {string} content
 * @param {string} key
 * @returns {{ content: string, existed: boolean }}
 */
function removeEntry (content, key) {
    assertValidSecretKey(key)
    const lines = splitLines(content)
    const remaining = lines.filter(line => readEntryKey(line) !== key)
    return {
        content: joinLines(remaining),
        existed: remaining.length !== lines.length
    }
}

export {
    parseValue,
    serializeValue,
    parseEntries,
    upsertEntry,
    removeEntry
}
