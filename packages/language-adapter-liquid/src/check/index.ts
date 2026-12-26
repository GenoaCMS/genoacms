import type { ComponentShape } from '@genoacms/internal/languageAdapter'
import type { Located } from '../diagnostics.js'
import type { Content } from '../tree.js'
import { checkAttributes } from './attributes.js'
import { checkBounds } from './bounds.js'
import { checkChildren } from './children.js'
import { checkFilters } from './filters.js'
import { checkNames } from './names.js'

type Check = (template: Content[], shape: ComponentShape) => Located[]

const CHECKS: readonly Check[] = [checkNames, checkFilters, checkAttributes, checkChildren, checkBounds]

export const checkTemplate = (template: Content[], shape: ComponentShape): Located[] =>
  CHECKS.flatMap(check => check(template, shape))
