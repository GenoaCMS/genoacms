import { join } from 'path'
import { isNotFound, isPreconditionFailed } from '@genoacms/contracts/storage'
import { readSignedDocument } from '#lib/script/signing/signedDocument.server.js'
import { ConflictError } from '#lib/script/components/conflict.js'
import {
  logRefusedManifest,
  readRawManifest,
  securityDirectory,
  writeSignedManifest,
  type RawManifest
} from '#lib/script/authorization/manifests.server.js'
import { messageOf } from '#lib/script/utils.js'
import type { JsonValue } from '#lib/script/signing/canonical.js'
import type { DocumentType } from '#lib/script/signing/envelope.js'
import { parseAgentsManifest, serializeAgentsManifest, type AgentRecord } from './manifest'

const agentsManifestPath = join(securityDirectory, 'agents.json')
const AGENTS_DOCUMENT: DocumentType = 'genoacms.agents.v1'
const EMPTY_AGENTS: JsonValue = { agents: {} }

interface StoredAgents {
  agents: AgentRecord[]
  version?: string
}

// ACCESS.CHANGE-1
function refusalOf (reason: string, cause?: unknown): Error {
  logRefusedManifest(reason, cause)
  if (cause === undefined) return new Error(reason)
  return new Error(`${reason}: ${messageOf(cause)}`, { cause })
}

async function readRawAgents (): Promise<RawManifest | undefined> {
  try {
    return await readRawManifest(agentsManifestPath)
  } catch (error) {
    if (isNotFound(error)) return undefined
    throw refusalOf(`manifest/unreadable: ${agentsManifestPath}`, error)
  }
}

function parsedAgentsJson (text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw refusalOf(`manifest/not-json: ${agentsManifestPath}`)
  }
}

async function verifiedAgents (text: string): Promise<AgentRecord[]> {
  const read = await readSignedDocument(parsedAgentsJson(text), AGENTS_DOCUMENT)
  if (!read.ok) throw refusalOf(`manifest/unverified: ${agentsManifestPath}: ${read.reason}`)
  const parsed = parseAgentsManifest(read.payload)
  if (!parsed.ok) throw refusalOf(`manifest/invalid: ${agentsManifestPath}: ${parsed.reason}`)
  return parsed.value
}

/**
 * AGENT.ACCOUNT-2, ACCESS.MANIFEST-2, ACCESS.CHANGE-1: the stored agents, for an administrator. An absent manifest is empty. One that
 * cannot be read or does not verify is refused, never replaced, as `authorization/administration.server.ts` does for users.
 */
async function readStoredAgentsForAdministration (): Promise<StoredAgents> {
  const raw = await readRawAgents()
  if (raw === undefined) return { agents: [] }
  return { agents: await verifiedAgents(raw.text), version: raw.version }
}

/** AGENT.ACCOUNT-2, COMPONENTS.HISTORY-2: written on condition that the manifest still has `version`, or is still absent. */
async function writeStoredAgents (agents: AgentRecord[], version: string | undefined): Promise<void> {
  try {
    await writeSignedManifest(agentsManifestPath, AGENTS_DOCUMENT, serializeAgentsManifest(agents) as unknown as JsonValue, version)
  } catch (error) {
    if (isPreconditionFailed(error)) throw new ConflictError('agents', version ?? 'absent')
    throw error
  }
}

export { agentsManifestPath, AGENTS_DOCUMENT, EMPTY_AGENTS, readStoredAgentsForAdministration, writeStoredAgents }
export type { StoredAgents }
