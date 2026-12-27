import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { posix } from 'node:path'

type Answer = (path: string, response: ServerResponse) => void

interface DocumentServer { address: string, requested: string[], close: () => Promise<void> }

const PREFIX = '/artifacts/'

const answerWith = (status: number, body = '', headers: Record<string, string> = {}): Answer => (_path, response) => {
  response.writeHead(status, headers)
  response.end(body)
}

const serving = (documents: Record<string, string>): Answer => (url, response) => {
  const path = posix.normalize(decodeURIComponent(url)).slice(PREFIX.length)
  if (Object.hasOwn(documents, path)) answerWith(200, documents[path])(url, response)
  else answerWith(404)(url, response)
}

async function serve (answer: Answer): Promise<DocumentServer> {
  const requested: string[] = []
  const server = createServer((request, response) => {
    requested.push(request.url ?? '')
    response.on('error', () => {})
    answer(request.url ?? '', response)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}${PREFIX.slice(0, -1)}`,
    requested,
    close: async () => {
      server.closeAllConnections()
      await new Promise(resolve => server.close(resolve))
    }
  }
}

export { serve, serving, answerWith, PREFIX }
export type { Answer, DocumentServer }
