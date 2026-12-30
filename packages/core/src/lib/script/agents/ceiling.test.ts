import { describe, it, expect } from 'vitest'
import { resolveSubject } from '#lib/script/authorization/resolution.js'
import type { Grant } from '#lib/script/authorization/grants.js'
import type { Role } from '#lib/script/authorization/roles.js'
import { importModule } from '#lib/script/testing/requests.js'

const ceiling = async () => await importModule('#lib/script/agents/ceiling.js')

const CONFIGURATION_PERMISSIONS = ['config:users:manage', 'config:roles:manage', 'config:keys:manage', 'config:security:manage']

const grantsOf = (...permissions: string[]): Grant[] => permissions.map(permission => ({ permission, resource: '*' }) as Grant)

describe('the agent ceiling', () => {
  it('AGENT.ACCOUNT-5: assigning an agent a role beyond the ceiling is refused', async () => {
    const { exceedsAgentCeiling, isAgentSubject } = await ceiling()

    for (const permission of [...CONFIGURATION_PERMISSIONS, '*']) {
      expect(exceedsAgentCeiling(grantsOf('compositions:read', permission)), permission).toBe(true)
    }
    expect(exceedsAgentCeiling(grantsOf('compositions:read', 'compositions:structure_edit', 'components:code'))).toBe(false)
    expect(isAgentSubject('agent:writer')).toBe(true)
    expect(isAgentSubject('writer')).toBe(false)
  })

  it('AGENT.ACCOUNT-5: a role granting config:webhooks:manage exceeds the ceiling', async () => {
    const { exceedsAgentCeiling } = await ceiling()

    expect(exceedsAgentCeiling(grantsOf('compositions:read', 'config:webhooks:manage'))).toBe(true)
  })

  it('AGENT.ACCOUNT-5: an agent whose roles exceed the ceiling anyway resolves with no grants', () => {
    const roles: Role[] = [{ name: 'Keys', grants: grantsOf('compositions:read', 'config:keys:manage') }]
    const source = {
      available: true as const,
      roles,
      users: [
        { subject: 'agent:declared', email: '', roles: ['Keys'] },
        { subject: 'person-1', email: 'person@example.com', roles: ['Keys'] }
      ]
    }

    const agent = resolveSubject('agent:declared', source)
    expect(agent.context.grants).toEqual([])
    expect(agent.warnings.some(warning => warning.startsWith('agent-ceiling:'))).toBe(true)

    expect(resolveSubject('person-1', source).context.grants).toHaveLength(2)
  })
})
