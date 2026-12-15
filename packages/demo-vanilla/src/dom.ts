import type { NodeFailure } from '@genoacms/sdk'
import type { Refusal } from '@genoacms/demo-support/refusal'
import { ui } from '@genoacms/demo-support/ui'

const main = document.querySelector('#app') as HTMLElement

const element = (tag: string, className: string, ...children: Array<Node | string>): HTMLElement => {
  const node = document.createElement(tag)
  node.className = className
  node.append(...children)
  return node
}

const loading = (): HTMLElement => {
  const spinner = element('div', ui.spinner)
  spinner.setAttribute('aria-hidden', 'true')
  const status = element('div', ui.status, spinner, element('p', '', 'Fetching and verifying…'))
  status.setAttribute('role', 'status')
  return status
}

const refusalBox = ({ reason, detail }: Refusal): HTMLElement => {
  const box = element('div', ui.refusal, element('h2', '', reason))
  if (detail !== undefined) box.append(element('pre', '', detail))
  return box
}

const failureNote = (failures: NodeFailure[]): HTMLElement[] => {
  if (failures.length === 0) return []
  const listed = failures.map(failure => `${failure.component} (${failure.reason})`).join('; ')
  return [element('aside', ui.failures, `${failures.length} component(s) did not run: ${listed}`)]
}

export { main, element, loading, refusalBox, failureNote }
