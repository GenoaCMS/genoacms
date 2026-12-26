import type { Diagnostic, SourceRequest } from '@genoacms/internal/languageAdapter'
import { checkTemplate } from './check/index.js'
import { placedIn } from './diagnostics.js'
import { readTemplate } from './read.js'
import { signatureOf } from './signature.js'

// LIQUID.ADAPTER-4
export const diagnosticsOf = ({ body, shape }: SourceRequest): Diagnostic[] => {
  const wrongShape = signatureOf(shape).diagnostics
  if (wrongShape.length > 0) return wrongShape
  const { template, diagnostics } = readTemplate(body)
  return placedIn(body, [...diagnostics, ...checkTemplate(template, shape)])
}
