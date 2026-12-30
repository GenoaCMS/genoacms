import type { CompilationRequest, CompilationResult, Diagnostic } from '@genoacms/internal/languageAdapter'
import type { GuardBudgets } from '@genoacms/internal/guards'
import { createLanguageAdapter } from '../index.js'
import { shapeOf, type Variable } from './shapes.js'

export const CEILINGS: GuardBudgets = { fuel: 1_000_000, depth: 100, allocation: 5_000_000 }

export const compilationOf = (
  body: string, variables: Variable[] = [], ceilings: Partial<GuardBudgets> = {}
): CompilationRequest => ({
  body,
  shape: shapeOf(variables),
  platform: 'web-esmodule',
  ceilings: { ...CEILINGS, ...ceilings },
  fetchOrigins: []
})

export const compile = async (
  body: string, variables: Variable[] = [], ceilings: Partial<GuardBudgets> = {}
): Promise<CompilationResult> =>
  await createLanguageAdapter().compileBundle(compilationOf(body, variables, ceilings))

export const diagnosticsOf = async (body: string, variables: Variable[] = []): Promise<Diagnostic[]> =>
  (await createLanguageAdapter().analyze({ body, shape: shapeOf(variables), platform: 'web-esmodule', fetchOrigins: [] })).diagnostics

export const rulesOf = (diagnostics: Diagnostic[]): string[] => diagnostics.map(diagnostic => diagnostic.rule)
