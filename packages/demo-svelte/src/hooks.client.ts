import type { HandleClientError } from '@sveltejs/kit/hooks'
import { bootError } from '#lib/bootError.js'

export const handleError: HandleClientError = bootError
