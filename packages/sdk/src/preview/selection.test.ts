import { describe, it, expect, vi, afterEach } from 'vitest'
import { createSelectionBoard } from './selection.js'

/** SDK.PREVIEW-6: the one selection the composition editor holds, and who is told when it changes. */

type Listener = (nodeUid?: string) => void

interface SelectionBoard {
  selected: (composition: string) => string | undefined
  follow: (composition: string, listener: Listener) => () => void
  highlight: (composition: string, nodeUid: string | null) => void
  clear: () => void
}

const selectionBoard = async (): Promise<SelectionBoard> => {
  return createSelectionBoard()
}

const calls = (listener: ReturnType<typeof vi.fn>): unknown[] => listener.mock.calls.map(([nodeUid]) => nodeUid)

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the selection board', () => {
  it('SDK.PREVIEW-6: highlight sets, replaces across compositions, and deduplicates the same selection', async () => {
    const board = await selectionBoard()
    const home = vi.fn()
    const about = vi.fn()
    board.follow('home', home)
    board.follow('about', about)

    board.highlight('home', 'a')
    expect(board.selected('home')).toBe('a')

    board.highlight('home', 'a')
    expect(board.selected('home')).toBe('a')
    expect(calls(home)).toEqual(['a'])

    board.highlight('about', 'b')
    expect(board.selected('home')).toBeUndefined()
    expect(board.selected('about')).toBe('b')

    board.highlight('about', 'c')
    expect(board.selected('about')).toBe('c')

    expect(calls(home)).toEqual(['a', undefined])
    expect(calls(about)).toEqual(['b', 'c'])
  })

  it('SDK.PREVIEW-6: null highlight clears only the held composition and ignores other compositions', async () => {
    const board = await selectionBoard()
    const home = vi.fn()
    const about = vi.fn()
    board.highlight('home', 'a')
    board.follow('home', home)
    board.follow('about', about)
    home.mockClear()

    board.highlight('about', null)
    expect(board.selected('home')).toBe('a')
    expect(home).not.toHaveBeenCalled()

    board.highlight('home', null)
    expect(board.selected('home')).toBeUndefined()

    board.highlight('home', null)

    expect(calls(home)).toEqual([undefined])
    expect(about).not.toHaveBeenCalled()
  })

  it('SDK.PREVIEW-6: selection is held without listeners and delivered synchronously on subscribe', async () => {
    const board = await selectionBoard()
    const home = vi.fn()
    const about = vi.fn()

    board.highlight('home', 'a')
    expect(board.selected('home')).toBe('a')

    board.follow('home', home)
    expect(calls(home)).toEqual(['a'])

    board.follow('about', about)
    expect(about).not.toHaveBeenCalled()
  })

  it('SDK.PREVIEW-6: clear notifies the held composition and keeps listeners registered', async () => {
    const board = await selectionBoard()
    const home = vi.fn()
    board.follow('home', home)
    board.highlight('home', 'a')
    home.mockClear()

    board.clear()
    expect(board.selected('home')).toBeUndefined()

    board.highlight('home', 'b')
    expect(board.selected('home')).toBe('b')

    expect(calls(home)).toEqual([undefined, 'b'])
  })

  it('SDK.PREVIEW-6: duplicate listeners are independent and stop is idempotent', async () => {
    const board = await selectionBoard()
    const listener = vi.fn()
    const stopFirst = board.follow('home', listener)
    board.follow('home', listener)

    stopFirst()
    stopFirst()
    board.highlight('home', 'a')

    expect(calls(listener)).toEqual(['a'])
  })

  it('SDK.PREVIEW-6: stopped, throwing, and superseded listeners follow delivery guarantees', async () => {
    const stopped = await selectionBoard()
    const stoppedLater = vi.fn()
    const stoppedLast = vi.fn()
    let stopLater = (): void => {}
    stopped.follow('home', () => { stopLater() })
    stopLater = stopped.follow('home', stoppedLater)
    stopped.follow('home', stoppedLast)
    stopped.highlight('home', 'old')
    expect(stoppedLater).not.toHaveBeenCalled()
    expect(calls(stoppedLast)).toEqual(['old'])

    const failing = await selectionBoard()
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    const afterFailure = vi.fn()
    failing.follow('home', () => { throw new Error('listener failed') })
    failing.follow('home', afterFailure)
    failing.highlight('home', 'old')
    expect(reported).toHaveBeenCalledTimes(1)
    expect(calls(afterFailure)).toEqual(['old'])

    const replaced = await selectionBoard()
    const replacedLater = vi.fn()
    replaced.follow('home', nodeUid => { if (nodeUid === 'old') replaced.highlight('home', 'new') })
    replaced.follow('home', replacedLater)
    replaced.highlight('home', 'old')
    expect(calls(replacedLater)).toEqual(['new'])
    expect(replaced.selected('home')).toBe('new')

    const cleared = await selectionBoard()
    const clearedLater = vi.fn()
    cleared.follow('home', nodeUid => { if (nodeUid === 'old') cleared.highlight('home', null) })
    cleared.follow('home', clearedLater)
    cleared.highlight('home', 'old')
    expect(calls(clearedLater)).toEqual([undefined])
    expect(cleared.selected('home')).toBeUndefined()
  })
})
