import { createServer, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

interface ReceivedRequest {
  method: string
  path: string
  headers: IncomingHttpHeaders
  body: string
}

type Answer = { status: number, headers?: Record<string, string>, delayMs?: number } | 'never'

type Answering = Answer | ((request: ReceivedRequest) => Answer | Promise<Answer>)

interface Receiver {
  origin: string
  url: string
  requests: ReceivedRequest[]
  answer: (next: Answering) => void
  close: () => Promise<void>
}

const open = new Set<Receiver>()

async function bodyOf (request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

async function received (request: IncomingMessage): Promise<ReceivedRequest> {
  return {
    method: request.method ?? '',
    path: request.url ?? '',
    headers: request.headers,
    body: await bodyOf(request)
  }
}

const after = async (ms: number): Promise<void> => { await new Promise(resolve => setTimeout(resolve, ms)) }

async function listening (server: Server): Promise<number> {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}

async function closed (server: Server): Promise<void> {
  server.closeAllConnections()
  await new Promise<void>(resolve => server.close(() => { resolve() }))
}

async function respond (answering: Answering, seen: ReceivedRequest, response: ServerResponse): Promise<void> {
  const answer = typeof answering === 'function' ? await answering(seen) : answering
  if (answer === 'never') return
  if (answer.delayMs !== undefined) await after(answer.delayMs)
  response.writeHead(answer.status, answer.headers).end()
}

/** A `node:http` server on 127.0.0.1, recording each request and answering what the test sets. */
async function startReceiver (first: Answering = { status: 204 }): Promise<Receiver> {
  let answering = first
  const requests: ReceivedRequest[] = []
  async function serve (request: IncomingMessage, response: ServerResponse): Promise<void> {
    const seen = await received(request)
    requests.push(seen)
    await respond(answering, seen, response)
  }
  const server = createServer((request, response) => {
    serve(request, response).catch((error: Error) => { response.destroy(error) })
  })
  const origin = `http://127.0.0.1:${await listening(server)}`
  const receiver: Receiver = {
    origin,
    url: `${origin}/hook`,
    requests,
    answer: next => { answering = next },
    close: async () => {
      open.delete(receiver)
      await closed(server)
    }
  }
  open.add(receiver)
  return receiver
}

async function closeReceivers (): Promise<void> {
  await Promise.all([...open].map(async receiver => { await receiver.close() }))
}

/** The URL of a port nothing listens on. */
async function refusedURL (): Promise<string> {
  const receiver = await startReceiver()
  await receiver.close()
  return receiver.url
}

export { startReceiver, closeReceivers, refusedURL }
export type { Receiver, ReceivedRequest, Answer, Answering }
