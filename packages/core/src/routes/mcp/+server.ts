import type { RequestHandler } from './$types'
import { getAuthContext } from '#lib/script/authorization/grants.server.js'
import { createAuthContext, withRequestIdentity, clientAddressOf, type AuthContext } from '#lib/script/authorization/context.js'
import { recordDenial } from '#lib/script/activity/record.server.js'
import { agentForToken } from '#lib/script/agents/authenticate.server.js'
import { handleMessage } from '#lib/script/mcp/protocol.js'
import { toolRegistry } from '#lib/script/mcp/tools/registry.server.js'

const BEARER = /^Bearer (.+)$/i
const PARSE_ERROR = -32700
const INVALID_REQUEST = -32600

const unauthorized = (): Response =>
  new Response(null, { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="genoacms"' } })

const methodNotAllowed = (): Response => new Response(null, { status: 405, headers: { Allow: 'POST' } })

const rpcError = (code: number, message: string): Response =>
  Response.json({ jsonrpc: '2.0', id: null, error: { code, message } })

function tokenOf (request: Request): string | undefined {
  return BEARER.exec(request.headers.get('authorization') ?? '')?.[1]
}

const unavailable = (): Response => new Response(null, { status: 503 })

// AGENT.ACCOUNT-1
async function subjectOf (token: string): Promise<string | undefined | Response> {
  try {
    return await agentForToken(token)
  } catch (error) {
    console.error(`[genoacms:mcp] the agent endpoint is closed: ${error instanceof Error ? error.message : String(error)}`)
    return unavailable()
  }
}

// AGENT.ACCOUNT-6
async function contextOf (subject: string): Promise<AuthContext | Response> {
  const context = await getAuthContext(subject)
  return context === 'unavailable' ? unavailable() : context ?? createAuthContext(subject, [])
}

async function parse (request: Request): Promise<{ message: unknown } | Response> {
  try {
    const message: unknown = JSON.parse(await request.text())
    return Array.isArray(message) ? rpcError(INVALID_REQUEST, 'Batches are not supported') : { message }
  } catch {
    return rpcError(PARSE_ERROR, 'Parse error')
  }
}

// AGENT.ENDPOINT-1, AGENT.ENDPOINT-2
export const POST: RequestHandler = async (event) => {
  const { request } = event
  const token = tokenOf(request)
  if (token === undefined) return unauthorized()
  const subject = await subjectOf(token)
  if (subject instanceof Response) return subject
  if (subject === undefined) return unauthorized()

  const context = await contextOf(subject)
  if (context instanceof Response) return context

  const parsed = await parse(request)
  if (parsed instanceof Response) return parsed
  const identified = withRequestIdentity(context, { address: clientAddressOf(event) }) // ACTIVITY.RECORD-6
  const response = await handleMessage(parsed.message, identified, toolRegistry, { onDenied: recordDenial }) // ACTIVITY.RECORD-4
  return response === undefined ? new Response(null, { status: 202 }) : Response.json(response)
}

export const GET: RequestHandler = methodNotAllowed
export const DELETE: RequestHandler = methodNotAllowed
