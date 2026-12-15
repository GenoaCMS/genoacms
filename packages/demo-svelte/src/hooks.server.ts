import type { HandleServerError } from '@sveltejs/kit/hooks'
import { bootError } from '#lib/bootError.js'

export const handleError: HandleServerError = input => {
  console.error(input.error)
  return bootError(input)
}
