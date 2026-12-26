import type { Diagnostic, SourceRequest } from '@genoacms/internal/languageAdapter'
import { checkTemplate } from './check/index.js'
import { placedIn } from './diagnostics.js'
import { readTemplate } from './read.js'
import { signatureOf } from './signature.js'
import type { Content } from './tree.js'

export interface Analyzed { template: Content[], diagnostics: Diagnostic[] }

// LIQUID.ADAPTER-4
export const readAndCheck = ({ body, shape }: SourceRequest): Analyzed => {
  const wrongShape = signatureOf(shape).diagnostics
  if (wrongShape.length > 0) return { template: [], diagnostics: wrongShape }
  const { template, diagnostics } = readTemplate(body)
  return { template, diagnostics: placedIn(body, [...diagnostics, ...checkTemplate(template, shape)]) }
}
