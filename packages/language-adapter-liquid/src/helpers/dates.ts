import { spend, type Run } from './run.js'
import { isObject } from './values.js'

// LIQUID.FILTER-6
export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'
]

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export const DAYS_BEFORE_MONTH = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]

export function momentAt (milliseconds: number): Date | null {
  const moment = new Date(Math.floor(milliseconds))
  return Number.isNaN(moment.getTime()) ? null : moment
}

export function isoMoment (text: string): Date | null {
  const found = /^(\d{4})-(\d\d)-(\d\d)(?:T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:[.,]\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3])(?::?[0-5]\d)?)?)?$/.exec(text)
  if (found === null) return null
  const [year, month, day, hour, minute, second] = found.slice(1).map(part => Number(part ?? 0))
  const moment = new Date(0)
  moment.setUTCFullYear(year, month - 1, day)
  moment.setUTCHours(hour, minute, second)
  return moment.getUTCMonth() === month - 1 && moment.getUTCDate() === day ? moment : null
}

export function momentOfDate (value: object): Date | null {
  try {
    return momentAt(Date.prototype.getTime.call(value))
  } catch {
    return null
  }
}

export function momentOf (value: unknown): Date | null {
  if (value === 'now' || value === 'today') return new Date()
  if (typeof value === 'string') return isoMoment(value)
  if (typeof value === 'number') return momentAt(value * 1000)
  return isObject(value) ? momentOfDate(value) : null
}

export function isLeapYear (year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}

export function dayOfYear (moment: Date): number {
  const month = moment.getUTCMonth()
  const leapDay = month > 1 && isLeapYear(moment.getUTCFullYear()) ? 1 : 0
  return DAYS_BEFORE_MONTH[month] + leapDay + moment.getUTCDate()
}

export function padded (value: number, width: number, filling: string): string {
  const digits = String(Math.abs(value)).padStart(width, filling)
  return value < 0 ? '-' + digits : digits
}

export function dateNumber (moment: Date, letter: string): [number, number, string?] | null {
  switch (letter) {
    case 'Y': return [moment.getUTCFullYear(), 4]
    case 'y': return [Math.abs(moment.getUTCFullYear() % 100), 2]
    case 'm': return [moment.getUTCMonth() + 1, 2]
    case 'd': return [moment.getUTCDate(), 2]
    case 'e': return [moment.getUTCDate(), 2, ' ']
    case 'j': return [dayOfYear(moment), 3]
    case 'H': return [moment.getUTCHours(), 2]
    case 'I': return [moment.getUTCHours() % 12 || 12, 2]
    case 'M': return [moment.getUTCMinutes(), 2]
    case 'S': return [moment.getUTCSeconds(), 2]
    default: return null
  }
}

export function dateWord (moment: Date, letter: string): string {
  switch (letter) {
    case 'A': return DAY_NAMES[moment.getUTCDay()]
    case 'a': return DAY_NAMES[moment.getUTCDay()].slice(0, 3)
    case 'B': return MONTH_NAMES[moment.getUTCMonth()]
    case 'b': return MONTH_NAMES[moment.getUTCMonth()].slice(0, 3)
    case 'p': return moment.getUTCHours() < 12 ? 'AM' : 'PM'
    default: return letter
  }
}

export function directive (moment: Date, flag: string, letter: string): string {
  const number = dateNumber(moment, letter)
  if (number === null) return dateWord(moment, letter)
  const [value, width, filling = '0'] = number
  return flag === '-' ? String(value) : padded(value, width, filling)
}

export function writtenDate (run: Run, moment: Date, format: string): string {
  const directives = /%(-?)([YymdejHIMSpAaBb%])/g
  let length = format.length
  for (const [found, flag, letter] of format.matchAll(directives)) length += directive(moment, flag, letter).length - found.length
  spend(run, 'allocation', length)
  return format.replace(directives, (_found, flag, letter) => directive(moment, flag, letter))
}

export function dated (run: Run, value: unknown, format: string): unknown {
  const moment = momentOf(value)
  return moment === null ? value : writtenDate(run, moment, format)
}
