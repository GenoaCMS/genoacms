import { createHmac } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'

const PERIOD_MS = 30_000
const CLOCK_MARGIN_MS = 5_000
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

const currentPeriod = (): number => Math.floor(Date.now() / PERIOD_MS)

function decodeBase32 (secret: string): Buffer {
  const bits = [...secret.replace(/=+$/, '')].map(letter => BASE32.indexOf(letter).toString(2).padStart(5, '0')).join('')
  return Buffer.from((bits.match(/.{8}/g) ?? []).map(byte => parseInt(byte, 2)))
}

/** The code of RFC 6238 for a time step, with SHA-1 and 6 digits. */
export function codeAt (secret: string, period: number): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(period))
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest()
  const offset = digest[digest.length - 1] & 0xf
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

/** Answers a code of the app that was never answered before: Google accepts each one once, up to one time step early. */
export function unusedCodesOf (secret: string): () => Promise<string> {
  let last = -Infinity
  return async () => {
    const period = Math.max(currentPeriod(), last + 1)
    last = period
    await wait(Math.max(0, (period - 1) * PERIOD_MS + CLOCK_MARGIN_MS - Date.now()))
    return codeAt(secret, period)
  }
}
