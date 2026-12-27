import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface PreviewSite {
  origin: string
  url: (composition: string, refuse?: string, node?: string) => string
  close: () => Promise<void>
}

const HOST = '127.0.0.1'

const SITE = `<!doctype html>
<meta charset="utf-8">
<title>Preview fixture</title>
<p id="target">The published page</p>
<script>
  const PROTOCOL = 'genoacms.preview.v1'
  const query = new URLSearchParams(location.search)
  const refuse = query.get('refuse')
  window.received = []
  window.highlights = []
  addEventListener('click', () => {
    const node = query.get('node')
    if (node !== null) parent.postMessage({ protocol: PROTOCOL, kind: 'select', composition: query.get('composition'), nodeUid: node }, '*')
  })
  addEventListener('message', event => {
    const message = event.data
    if (event.source === parent && message?.protocol === PROTOCOL && message.kind === 'highlight') window.highlights.push(message)
    if (event.source !== parent || message?.protocol !== PROTOCOL || message.kind !== 'draft') return
    window.received.push({ origin: event.origin, data: message })
    const answer = refuse === null ? { kind: 'accepted' } : { kind: 'refused', reason: refuse }
    parent.postMessage({ protocol: PROTOCOL, id: message.id, ...answer }, event.origin)
  })
  parent.postMessage({ protocol: PROTOCOL, kind: 'ready', composition: query.get('composition') }, '*')
</script>
`

const serveSite = (): Server => createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  response.end(SITE)
})

const listening = async (server: Server): Promise<string> =>
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, HOST, () => { resolve(`http://${HOST}:${(server.address() as AddressInfo).port}`) })
  })

const closed = async (server: Server): Promise<void> => {
  server.closeAllConnections()
  await new Promise<void>(resolve => { server.close(() => { resolve() }) })
}

export async function startPreviewSite (): Promise<PreviewSite> {
  const server = serveSite()
  const origin = await listening(server)
  return {
    origin,
    url: (composition, refuse, node) => `${origin}/?${new URLSearchParams({ composition, ...(refuse === undefined ? {} : { refuse }), ...(node === undefined ? {} : { node }) }).toString()}`,
    close: async () => { await closed(server) }
  }
}
