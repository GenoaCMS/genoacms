// SDK.RENDER-2, SDK.D-1

/** A module's exports, as `import()` yields them. */
type ModuleNamespace = Record<string, unknown>

/** How source text becomes a module. Replaceable. */
type ModuleLoader = (code: string) => Promise<ModuleNamespace>

/**
 * Loaded, or the reason it could not be.
 *
 * Discriminated rather than thrown, for the reason a verdict is: one component failing to evaluate
 * is a fact about that node, and a renderer has to be able to report it without the whole composition
 * becoming an exception.
 */
type Loaded<T> =
  | { ok: true, value: T }
  | { ok: false, reason: string }

// SDK.RENDER-2, SDK.D-20
const importsBlobURLs = (): boolean =>
  typeof globalThis.window !== 'undefined' && typeof URL.createObjectURL === 'function'

const fromBlobURL: ModuleLoader = async (code) => {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
  try {
    return await import(/* @vite-ignore */ url) as ModuleNamespace
  } finally {
    // SDK.D-20
    URL.revokeObjectURL(url)
  }
}

const fromDataURL: ModuleLoader = async (code) => {
  const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(code)))
  return await import(/* @vite-ignore */ `data:text/javascript;base64,${encoded}`) as ModuleNamespace
}

/** The loader this host can actually use. */
const defaultLoader: ModuleLoader = async (code) =>
  await (importsBlobURLs() ? fromBlobURL : fromDataURL)(code)

/**
 * Evaluates verified source as a module.
 *
 * A module that throws while evaluating is reported, not raised. Verified code is still code that
 * can be wrong, and an author's mistake in one component is not grounds for failing the request.
 */
const loadModule = async (
  code: string,
  loader: ModuleLoader = defaultLoader
): Promise<Loaded<ModuleNamespace>> => {
  try {
    return { ok: true, value: await loader(code) }
  } catch (error) {
    return { ok: false, reason: `module-evaluation-failed: ${String(error)}` }
  }
}

/**
 * The component function a module is supposed to export.
 *
 * **A component's entry is the default export**, always, whatever the component is called. It used to
 * be an export named after the component, and this looked one up by name — a rule that made a
 * component's name its identifier too, so a component called `my-hero` could be authored and never
 * published. The CMS now emits the whole declaration around an author's body, under a fixed internal
 * name, and a name is free text again.
 *
 * Nothing is looked up by the component's name here as a result, which also removes a way for the
 * composition and the artifact to disagree: a node naming one component could not reach into a bundle built
 * for another and find something callable.
 */
const entryFunction = (namespace: ModuleNamespace): Loaded<(...args: never[]) => unknown> => {
  const exported = namespace.default
  if (exported === undefined) {
    return {
      ok: false,
      reason: 'executable-missing-export: the bundle has no default export'
    }
  }
  if (typeof exported !== 'function') {
    return {
      ok: false,
      reason: `executable-export-not-a-function: the default export is ${typeof exported}`
    }
  }
  return { ok: true, value: exported as (...args: never[]) => unknown }
}

export { loadModule, entryFunction, defaultLoader }
export type { ModuleLoader, ModuleNamespace, Loaded }
