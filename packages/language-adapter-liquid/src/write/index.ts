import type { ComponentShape } from '@genoacms/internal/languageAdapter'
import type { GuardBudgets } from '@genoacms/internal/guards'
import { transform } from 'esbuild'
import { HELPERS } from '../helpers/text.js'
import { ADDRESS_ATTRIBUTES, HANDLER_PREFIX, REFUSED_ATTRIBUTES, RENDER_REFUSED_ELEMENTS, SCRIPT_SCHEMES } from '../rules.js'
import type { Content } from '../tree.js'
import { writeComponent } from './component.js'
import { literal } from './literals.js'

export { UnwrittenFilter } from './filters.js'

const list = (name: string, items: Iterable<string>): string =>
  `const ${name} = [${[...items].map(literal).join(', ')}]`

// LIQUID.OUTPUT-2, LIQUID.OUTPUT-4
const SHARED_LISTS = [
  list('ADDRESS_ATTRIBUTES', ADDRESS_ATTRIBUTES),
  list('REFUSED_ATTRIBUTES', REFUSED_ATTRIBUTES),
  `const HANDLER_PREFIX = ${literal(HANDLER_PREFIX)}`,
  list('SCRIPT_SCHEMES', SCRIPT_SCHEMES),
  `const REFUSED_IN_TEXT = ${literal([...RENDER_REFUSED_ELEMENTS, 'template'].join(','))}`
].join('\n')

// LIQUID.ADAPTER-2
export const writeModule = async (
  template: Content[], shape: ComponentShape, ceilings: GuardBudgets
): Promise<string> => {
  const source = [SHARED_LISTS, HELPERS, writeComponent(template, shape, ceilings)].join('\n')
  const { code } = await transform(source, { loader: 'js', format: 'esm', target: 'es2020', treeShaking: true })
  return code
}
