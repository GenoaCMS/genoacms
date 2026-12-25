import { vi } from 'vitest'

const REFRESH_WAIT_MS = 5_000

/** Runs `work` on fake timers, past the wait SDK.READ-4 puts before an unknown `keyId`'s read. */
const pastRefreshWait = async <T>(work: () => Promise<T>): Promise<T> => {
  vi.useFakeTimers()
  try {
    const working = work()
    working.catch(() => {})
    await vi.advanceTimersByTimeAsync(REFRESH_WAIT_MS)
    return await working
  } finally {
    vi.useRealTimers()
  }
}

export { pastRefreshWait }
