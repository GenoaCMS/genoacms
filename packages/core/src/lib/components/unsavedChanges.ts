import type { beforeNavigate } from '$app/navigation'

type GuardedNavigation = Parameters<Parameters<typeof beforeNavigate>[0]>[0]

export type { GuardedNavigation }
