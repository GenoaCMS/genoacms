import type { AuthContext } from '#lib/script/authorization/context.js'

type Handler = (ctx: AuthContext, args: Record<string, unknown>) => Promise<unknown>
type Translation = (error: unknown) => unknown

/** The handler, throwing what `translate` makes of each error it throws (AGENT.ENDPOINT-4). */
function translating<A extends unknown[], R> (translate: Translation, handler: (...args: A) => Promise<R>) {
  return async (...args: A): Promise<R> => {
    try {
      return await handler(...args)
    } catch (error) {
      throw translate(error)
    }
  }
}

/** Each handler under its own name, translating its errors (AGENT.ENDPOINT-4). */
function translatingEach<T extends Record<string, Handler>> (translate: Translation, handlers: T): T {
  const entries = Object.entries(handlers).map(([name, handler]) => [name, translating(translate, handler)])
  return Object.fromEntries(entries) as T
}

export { translating, translatingEach }
export type { Translation }
