import type { DOMPurify } from 'dompurify'
import { lexer, parser } from 'marked'

/** COMPONENTS.TREE-3 */
export const markdownToHTML = (markdown: string, purifier: Pick<DOMPurify, 'sanitize'>): string =>
  purifier.sanitize(parser(lexer(markdown)), { FORBID_TAGS: ['style', 'form'] })
