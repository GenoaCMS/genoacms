import type { BrowserCommand } from 'vitest/node'

/** A vitest browser command: the HTML the server renders of a component, given by its path from the package root. */
export const renderOnServer: BrowserCommand<[component: string, props: Record<string, unknown>]> = async (context, component, props) => {
  const { default: Component } = await context.project.vite.ssrLoadModule(component)
  const { render } = await context.project.vite.ssrLoadModule('svelte/server')
  return render(Component, { props }).body as string
}
