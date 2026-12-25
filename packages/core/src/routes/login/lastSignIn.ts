// CONTRACT.SIGNIN-15
const KEY = 'genoacms.lastSignIn'

function fromStorage<T> (use: (storage: Storage) => T): T | null {
  try {
    return use(localStorage)
  } catch {
    return null
  }
}

const rememberedSignIn = (): string | null => fromStorage(storage => storage.getItem(KEY))

function rememberSignIn (address: string): void {
  fromStorage(storage => { storage.setItem(KEY, address) })
}

export { rememberedSignIn, rememberSignIn }
