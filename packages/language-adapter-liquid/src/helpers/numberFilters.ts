import { type Run } from './run.js'
import { numberOf } from './values.js'

// LIQUID.FILTER-3
export function added (_run: Run, value: unknown, other: unknown): number {
  return numberOf(value) + numberOf(other)
}

export function subtracted (_run: Run, value: unknown, other: unknown): number {
  return numberOf(value) - numberOf(other)
}

export function multiplied (_run: Run, value: unknown, other: unknown): number {
  return numberOf(value) * numberOf(other)
}

export function isFlooredPastZero (left: number, right: number): boolean {
  const rest = left % right
  return rest !== 0 && (rest < 0) !== (right < 0)
}

export function quotientOf (left: number, right: number): number {
  if (!Number.isInteger(left) || !Number.isInteger(right)) return left / right
  const towardZero = Math.round((left - left % right) / right)
  return isFlooredPastZero(left, right) ? towardZero - 1 : towardZero
}

export function remainderOf (left: number, right: number): number {
  return isFlooredPastZero(left, right) ? left % right + right : left % right
}

export function divided (_run: Run, value: unknown, other: unknown): number | null {
  const by = numberOf(other)
  return by === 0 ? null : quotientOf(numberOf(value), by)
}

export function moduloOf (_run: Run, value: unknown, other: unknown): number | null {
  const by = numberOf(other)
  return by === 0 ? null : remainderOf(numberOf(value), by)
}

export function cutAndRounded (digits: string, kept: number, decimals: number): number {
  const head = BigInt('0' + digits.slice(0, kept))
  const up = BigInt(digits[kept] >= '5' ? 1 : 0)
  return Number(String(head + up) + 'e' + String(-decimals))
}

export function roundedTo (number: number, decimals: number): number {
  if (!Number.isFinite(number)) return number
  const [mantissa, exponent] = Math.abs(number).toExponential().split('e')
  const digits = mantissa.replace('.', '')
  const kept = Number(exponent) + 1 + decimals
  if (kept >= digits.length) return number
  const magnitude = kept < 0 ? 0 : cutAndRounded(digits, kept, decimals)
  return number < 0 && magnitude !== 0 ? -magnitude : magnitude
}

export function rounded (_run: Run, value: unknown, decimals?: unknown): number {
  return roundedTo(numberOf(value), Math.floor(numberOf(decimals)))
}

export function floored (_run: Run, value: unknown): number {
  return Math.floor(numberOf(value))
}

export function ceiled (_run: Run, value: unknown): number {
  return Math.ceil(numberOf(value))
}

export function absolute (_run: Run, value: unknown): number {
  return Math.abs(numberOf(value))
}

export function atLeast (_run: Run, value: unknown, other: unknown): number {
  return Math.max(numberOf(value), numberOf(other))
}

export function atMost (_run: Run, value: unknown, other: unknown): number {
  return Math.min(numberOf(value), numberOf(other))
}
