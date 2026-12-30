import { describe, it, expect, afterEach } from 'vitest'
import { flushSync, mount, unmount, type Component } from 'svelte'
import { page, userEvent } from 'vitest/browser'
import { reactive } from '#lib/script/testing/reactive.svelte.js'
import '../../../../../../../../app.css'

interface Resource { bucket: string, name: string }
interface Message { eventName: string, data?: unknown }

let mounted: ReturnType<typeof mount> | undefined
const channels: BroadcastChannel[] = []

const storageResource = async (): Promise<Component<Record<string, unknown>>> => {
  const path = './StorageResource.svelte'
  return (await import(/* @vite-ignore */ path)).default
}

afterEach(() => {
  for (const channel of channels.splice(0)) channel.close()
  if (mounted !== undefined) unmount(mounted)
  mounted = undefined
  document.body.innerHTML = ''
})

const file = (name: string): Resource => ({ bucket: 'b', name })

async function open (value: Resource[]): Promise<{ sent: () => Resource[][] }> {
  const sent: Resource[][] = []
  const data = reactive({
    uid: 'files-1',
    name: 'Files',
    type: 'storageResource',
    schema: { type: 'array', title: 'Files', description: '', required: false },
    value
  })
  mounted = mount(await storageResource(), {
    target: document.body,
    props: {
      data,
      onvalue: (next: Resource[]) => {
        data.value = next
        sent.push(JSON.parse(JSON.stringify(next)))
      }
    }
  })
  flushSync()
  return { sent: () => sent }
}

async function pick (chosen: Resource[]): Promise<Message[]> {
  const link = page.getByRole('link', { name: 'Choose files' }).element()
  const selectionId = new URL(link.getAttribute('href') ?? '', location.origin).searchParams.get('selectionId') ?? ''
  const picker = new BroadcastChannel(selectionId)
  channels.push(picker)
  const received: Message[] = []
  const next = (eventName: string): Promise<Message> => new Promise(resolve => {
    picker.addEventListener('message', function listen (event: MessageEvent<Message>) {
      received.push(event.data)
      if (event.data.eventName !== eventName) return
      picker.removeEventListener('message', listen)
      resolve(event.data)
    })
  })
  const initData = next('selectionInitData')
  picker.postMessage({ eventName: 'selectionInit' })
  await initData
  const kill = next('selectionKill')
  picker.postMessage({ eventName: 'selectionDone', data: chosen })
  await kill
  flushSync()
  return received
}

async function dragByKeyboard (handle: string, key: 'ArrowUp' | 'ArrowDown', index = 0): Promise<void> {
  const button = page.getByRole('button', { name: handle, exact: true }).nth(index).element() as HTMLElement
  button.focus()
  await userEvent.keyboard('{Enter}')
  flushSync()
  await userEvent.keyboard(`{${key}}`)
  flushSync()
  await userEvent.keyboard('{Escape}')
  flushSync()
}

describe('ordering the files', () => {
  it('COMPONENTS.COMPOSITION-22: storage resources render leading drag handles, reorder, remove individually, and preserve order on picker confirm', async () => {
    const editor = await open([file('1.png'), file('2.png')])

    for (const handle of ['Drag 1.png', 'Drag 2.png']) {
      const button = page.getByRole('button', { name: handle }).element()
      expect(button.parentElement?.firstElementChild).toBe(button)
    }
    expect(page.getByRole('button', { name: /Move (Up|Down)/ }).elements()).toHaveLength(0)

    await dragByKeyboard('Drag 1.png', 'ArrowDown')
    expect(editor.sent().at(-1)).toEqual([file('2.png'), file('1.png')])

    await pick([file('1.png'), file('2.png'), file('3.png')])
    expect(editor.sent().at(-1)).toEqual([file('2.png'), file('1.png'), file('3.png')])

    await page.getByRole('button', { name: 'Remove 2.png' }).click()
    expect(editor.sent().at(-1)).toEqual([file('1.png'), file('3.png')])

    await pick([file('3.png'), file('3.png'), file('4.png')])
    expect(editor.sent().at(-1)).toEqual([file('3.png'), file('4.png')])
  })

  it('COMPONENTS.COMPOSITION-22: the file list is not wrapped in the link, and Choose files is its own control', async () => {
    await open([file('1.png')])

    expect(page.getByRole('link', { name: 'Choose files' }).element().getAttribute('target')).toBe('_blank')
    expect(document.querySelector('a:has(button[aria-label^="Remove"])')).toBeNull()
  })
})
