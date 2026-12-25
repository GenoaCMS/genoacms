import type { google } from '@google-cloud/functions/build/protos/protos.js'
import { createReadStream } from 'node:fs'
import { v2 } from '@google-cloud/functions'
import { GoogleAuth } from 'google-auth-library'
import type { ServiceAccount } from '../shared/serviceAccount.js'
import { buildConfig, serviceConfig, type FunctionSettings } from './settings.js'
type IStorageSource = google.cloud.functions.v2.IStorageSource
type ICloudFunction = google.cloud.functions.v2.IFunction

const GRPC_NOT_FOUND = 5
const CLOUD_RUN_API = 'https://run.googleapis.com/v2'
const CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform'
const CONDITIONAL_POLICY_VERSION = 3
const RUN_INVOKER_ROLE = 'roles/run.invoker'
const PUBLIC_MEMBER = 'allUsers'
type FunctionServiceClient = InstanceType<typeof v2.FunctionServiceClient>

interface FunctionTarget {
  projectId: string
  region: string
  functionName: string
}

interface DeployedFunction {
  url: string | undefined
  service: string
}

interface IamBinding {
  role: string
  members?: string[]
  condition?: unknown
}

interface IamPolicy {
  bindings?: IamBinding[]
  etag?: string
  version?: number
}

// GCP.DEPLOYMENT-13
function createFunctionsClient (credentials?: ServiceAccount): FunctionServiceClient {
  return new v2.FunctionServiceClient(credentials === undefined ? {} : { credentials })
}

async function uploadArchive (client: FunctionServiceClient, projectId: string, region: string, archivePath: string): Promise<IStorageSource> {
  const location = client.locationPath(projectId, region)
  const [urlResponse] = await client.generateUploadUrl({ parent: location })
  const uploadUrl = urlResponse.uploadUrl
  const storageSource = urlResponse.storageSource
  if (!uploadUrl || !storageSource) throw new Error('Upload URL not found')
  const sourceArchiveStream = createReadStream(archivePath)
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    // @ts-expect-error: invalid typings
    body: sourceArchiveStream,
    duplex: 'half',
    headers: {
      'Content-Type': 'application/zip'
    }
  })
  if (!response.ok) throw new Error(`deploy/upload-failed: ${response.status} ${response.statusText}`)
  return storageSource
}

// GCP.DEPLOYMENT-9
async function functionExists (client: FunctionServiceClient, name: string): Promise<boolean> {
  try {
    await client.getFunction({ name })
    return true
  } catch (error) {
    if ((error as { code?: number }).code === GRPC_NOT_FOUND) return false
    throw error
  }
}

// GCP.DEPLOYMENT-11, GCP.D-1
async function completeOperation (operation: { promise: () => Promise<unknown[]> }): Promise<ICloudFunction> {
  try {
    const [result] = await operation.promise()
    return result as ICloudFunction
  } catch (error) {
    throw new Error(`deploy/function-failed: ${(error as Error).message}`, { cause: error })
  }
}

// GCP.DEPLOYMENT-15
function backingService ({ projectId, region, functionName }: FunctionTarget, deployed: ICloudFunction): string {
  const service = deployed.serviceConfig?.service ?? ''
  return service === '' ? `projects/${projectId}/locations/${region}/services/${functionName}` : service
}

// GCP.DEPLOYMENT-10, GCP.DEPLOYMENT-12, GCP.DEPLOYMENT-15, GCP.D-1
async function deployFunction (client: FunctionServiceClient, target: FunctionTarget, storageSource: IStorageSource, settings: FunctionSettings): Promise<DeployedFunction> {
  const { projectId, region, functionName } = target
  const name = client.functionPath(projectId, region, functionName)
  const request = {
    functionId: functionName,
    parent: client.locationPath(projectId, region),
    function: { name, buildConfig: buildConfig(settings, storageSource), serviceConfig: serviceConfig(settings) }
  }
  const [operation] = await functionExists(client, name)
    ? await client.updateFunction(request)
    : await client.createFunction(request)
  const result = await completeOperation(operation)
  return { url: result.url ?? result.serviceConfig?.uri ?? undefined, service: backingService(target, result) }
}

// GCP.DEPLOYMENT-13, GCP.DEPLOYMENT-15
async function operatorToken (credentials?: ServiceAccount): Promise<string> {
  const auth = new GoogleAuth({ scopes: [CLOUD_PLATFORM_SCOPE], ...(credentials === undefined ? {} : { credentials }) })
  return await auth.getAccessToken() as string
}

// GCP.DEPLOYMENT-15
async function iamFailure (method: string, response: Response): Promise<Error> {
  const body = await response.text()
  const detail = body === '' ? '' : `: ${body}`
  return new Error(`deploy/iam-failed: ${method} failed (${response.status} ${response.statusText})${detail}`)
}

// GCP.DEPLOYMENT-15
async function getIamPolicy (service: string, token: string): Promise<IamPolicy> {
  const url = `${CLOUD_RUN_API}/${service}:getIamPolicy?options.requestedPolicyVersion=${CONDITIONAL_POLICY_VERSION}`
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok) throw await iamFailure('getIamPolicy', response)
  return await response.json() as IamPolicy
}

// GCP.DEPLOYMENT-15
async function setIamPolicy (service: string, token: string, policy: IamPolicy): Promise<void> {
  const response = await fetch(`${CLOUD_RUN_API}/${service}:setIamPolicy`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ policy })
  })
  if (!response.ok) throw await iamFailure('setIamPolicy', response)
}

const isUnconditionalInvoker = (binding: IamBinding): boolean => binding.role === RUN_INVOKER_ROLE && binding.condition === undefined

const isPublic = (bindings: IamBinding[]): boolean =>
  bindings.some(binding => isUnconditionalInvoker(binding) && binding.members?.includes(PUBLIC_MEMBER) === true)

function addPublicMember (bindings: IamBinding[]): IamBinding[] {
  const invoker = bindings.find(isUnconditionalInvoker)
  if (invoker === undefined) return [...bindings, { role: RUN_INVOKER_ROLE, members: [PUBLIC_MEMBER] }]
  return bindings.map(binding => binding === invoker ? { ...binding, members: [...binding.members ?? [], PUBLIC_MEMBER] } : binding)
}

// GCP.DEPLOYMENT-15
function withPublicInvoker (policy: IamPolicy): { changed: boolean, policy: IamPolicy } {
  const bindings = policy.bindings ?? []
  if (isPublic(bindings)) return { changed: false, policy }
  return { changed: true, policy: { ...policy, bindings: addPublicMember(bindings) } }
}

// GCP.DEPLOYMENT-15, GCP.D-15
async function ensurePublicAccess (service: string, credentials?: ServiceAccount): Promise<void> {
  const token = await operatorToken(credentials)
  const { changed, policy } = withPublicInvoker(await getIamPolicy(service, token))
  if (changed) await setIamPolicy(service, token, policy)
}

export { createFunctionsClient, uploadArchive, deployFunction, ensurePublicAccess }
export type { FunctionTarget, FunctionServiceClient, DeployedFunction }
