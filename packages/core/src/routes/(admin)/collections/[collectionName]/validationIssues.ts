import type { ValidationIssue } from '#lib/script/database/errors.js'

// DOC-5, DOC-8
const describeIssue = ({ instancePath, keyword }: ValidationIssue): string => `${instancePath || '/'} ${keyword}`

// DOC-5, EDT-2
function failureMessage (text: string | undefined, fallback: string, issues: ValidationIssue[] | undefined): string {
  const headline = text || fallback
  if (!issues || issues.length === 0) return headline
  return `${headline}: ${issues.map(describeIssue).join('; ')}`
}

export { failureMessage }
