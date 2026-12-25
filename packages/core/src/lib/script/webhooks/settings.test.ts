import { describe, it, expect } from 'vitest'
import { importModule, type Parsed } from '#lib/script/testing/requests.js'

const settings = async (): Promise<Parsed> => await importModule('#lib/script/webhooks/settings.js')

const BOUNDS = [
  ['attempts', 1, 5],
  ['attemptTimeoutSeconds', 1, 30],
  ['backoffMilliseconds', 0, 10_000],
  ['budgetSeconds', 1, 120]
] as const

describe('the delivery settings', () => {
  it('WEBHOOKS.SETTINGS-1: each setting is refused outside its bounds or when not an integer', async () => {
    const { parseStoredSettings } = await settings()

    for (const [setting, min, max] of BOUNDS) {
      for (const value of [min - 1, max + 1, 1.5]) {
        expect(parseStoredSettings({ [setting]: value }), `${setting} ${value}`)
          .toEqual({ ok: false, reason: `webhooks/invalid-setting: ${setting} must be an integer from ${min} to ${max}` })
      }
      for (const value of [min, max]) {
        expect(parseStoredSettings({ [setting]: value })).toEqual({ ok: true, settings: { [setting]: value } })
      }
    }
  })

  it('WEBHOOKS.SETTINGS-2: a declared setting wins, a stored one fills, a default completes', async () => {
    const { effectiveSettings } = await settings()

    expect(effectiveSettings({ attempts: 1 }, { attempts: 5, budgetSeconds: 60 }))
      .toEqual({ attempts: 1, budgetSeconds: 60, attemptTimeoutSeconds: 5, backoffMilliseconds: 1000 })
  })
})
