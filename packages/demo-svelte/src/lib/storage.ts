import { httpSource } from '@genoacms/sdk'
import { origin } from './env'

export const storage = httpSource(origin)
