import { compileBundle } from '@genoacms/language-adapter-ts/runtime'
import { dynamicNode } from './compositions.js'

/** A component compiled by the real adapter that asks its data bridge for `BRIDGE_URL`. */
const BRIDGE_ORIGIN = 'https://api.example.com'
const BRIDGE_URL = `${BRIDGE_ORIGIN}/data`

const compiledBridgeCaller = async (): Promise<string> => {
  const compiled = await compileBundle({
    body: `bridge.fetch("${BRIDGE_URL}")\nreturn dom.element("p")`,
    shape: { attributes: {}, attributeOrder: [] },
    platform: 'web-esmodule',
    ceilings: { fuel: 100_000, depth: 50, allocation: 100_000 },
    fetchOrigins: [BRIDGE_ORIGIN]
  })
  if (compiled.executableCode === undefined) {
    throw new Error(compiled.diagnostics.map(one => one.message).join('; '))
  }
  return compiled.executableCode
}

const bridgeCallerNode = async () => dynamicNode('Caller', [], [], await compiledBridgeCaller())

export { BRIDGE_URL, bridgeCallerNode }
