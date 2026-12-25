type Ingress = 'all' | 'internal' | 'internal-and-gclb'

/** The function's settings, as the gcp target's options name them (architecture GCP.D-3). */
export interface FunctionSettings {
  runtime?: string
  memory?: string
  timeoutSeconds?: number
  minInstances?: number
  maxInstances?: number
  ingress?: Ingress
  serviceAccount?: string
  /** Unless false, the deploy grants allUsers roles/run.invoker on the function's Cloud Run service (architecture GCP.D-15). */
  allowUnauthenticated?: boolean
  /** Given to the build as SvelteKit's paths.origin: the origin browsers use, when a proxy rewrites the forwarded host (architecture GCP.D-5). */
  origin?: string
  /** Set as XFF_DEPTH: which X-Forwarded-For entry, from the right, is the client (architecture GCP.D-5). */
  xffDepth?: number
}

const SETTING_KEYS: readonly string[] = ['runtime', 'memory', 'timeoutSeconds', 'minInstances', 'maxInstances', 'ingress', 'serviceAccount', 'allowUnauthenticated', 'origin', 'xffDepth']
const DEFAULT_RUNTIME = 'nodejs24'

// GCP.DEPLOYMENT-1, GCP.DEPLOYMENT-3
const INGRESS_SETTING_BY_OPTION: Record<Ingress, number> = { all: 1, internal: 2, 'internal-and-gclb': 3 }

const isInteger = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): boolean =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max

const matches = (value: unknown, pattern: RegExp): boolean => typeof value === 'string' && pattern.test(value)

// GCP.DEPLOYMENT-4, GCP.DEPLOYMENT-14
const RULES: Record<string, [(value: unknown) => boolean, string]> = {
  runtime: [value => matches(value, /^nodejs\d+$/), "runtime must be a Node.js runtime such as 'nodejs24'"],
  memory: [value => matches(value, /^\d+(M|Mi|G|Gi)$/), "memory must be a size such as '512Mi' or '1Gi'"],
  timeoutSeconds: [value => isInteger(value, 1, 3600), 'timeoutSeconds must be an integer from 1 to 3600'],
  minInstances: [value => isInteger(value, 0), 'minInstances must be an integer of at least 0'],
  maxInstances: [value => isInteger(value, 1), 'maxInstances must be an integer of at least 1'],
  ingress: [value => typeof value === 'string' && Object.hasOwn(INGRESS_SETTING_BY_OPTION, value), "ingress must be 'all', 'internal' or 'internal-and-gclb'"],
  serviceAccount: [value => matches(value, /^[^@\s]+@[^@\s]+$/), 'serviceAccount must be a service account email'],
  allowUnauthenticated: [value => typeof value === 'boolean', 'allowUnauthenticated must be a boolean'],
  origin: [value => matches(value, /^https?:\/\/[^/\s]+$/), "origin must be an absolute http(s) origin such as 'https://cms.example.com'"],
  xffDepth: [value => isInteger(value, 1), 'xffDepth must be an integer of at least 1']
}

function instanceOrder (options: Record<string, unknown>): string[] {
  const { minInstances: min, maxInstances: max } = options
  if (!isInteger(min, 0) || !isInteger(max, 1)) return []
  return (min as number) > (max as number) ? ['minInstances must not exceed maxInstances'] : []
}

// GCP.DEPLOYMENT-4, GCP.DEPLOYMENT-14
function validateSettings (options: unknown): string[] {
  const record = typeof options === 'object' && options !== null ? options as Record<string, unknown> : {}
  const reasons = SETTING_KEYS
    .filter(key => record[key] !== undefined && !RULES[key][0](record[key]))
    .map(key => RULES[key][1])
  return [...reasons, ...instanceOrder(record)]
}

// GCP.DEPLOYMENT-3, GCP.DEPLOYMENT-10
function buildConfig (settings: FunctionSettings, storageSource: object): object {
  return { entryPoint: 'genoacms', runtime: settings.runtime ?? DEFAULT_RUNTIME, source: { storageSource } }
}

// GCP.DEPLOYMENT-10, GCP.DEPLOYMENT-14, GCP.Q-1, GCP.D-8
function environmentVariables (settings: FunctionSettings): Record<string, string> {
  return {
    NODE_ENV: 'production',
    IGNORED_ROUTES: '',
    ...(settings.xffDepth === undefined ? {} : { XFF_DEPTH: String(settings.xffDepth) })
  }
}

// GCP.DEPLOYMENT-3, GCP.DEPLOYMENT-10, GCP.D-3
function serviceConfig (settings: FunctionSettings): object {
  return {
    minInstanceCount: settings.minInstances ?? 0,
    maxInstanceCount: settings.maxInstances ?? 1,
    ingressSettings: INGRESS_SETTING_BY_OPTION[settings.ingress ?? 'all'],
    environmentVariables: environmentVariables(settings),
    ...(settings.memory === undefined ? {} : { availableMemory: settings.memory }),
    ...(settings.timeoutSeconds === undefined ? {} : { timeoutSeconds: settings.timeoutSeconds }),
    ...(settings.serviceAccount === undefined ? {} : { serviceAccountEmail: settings.serviceAccount })
  }
}

export { SETTING_KEYS, DEFAULT_RUNTIME, validateSettings, buildConfig, serviceConfig }
export type { Ingress }
