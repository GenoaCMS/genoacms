import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const ENTRY = fileURLToPath(new URL('../src/helpers/index.ts', import.meta.url))
const EXPORTS = /\nexport \{[^}]*\};\n$/

const withoutExports = code => {
  if (!EXPORTS.test(code)) throw new Error('the joined helpers do not end with their exports')
  return code.replace(EXPORTS, '\n')
}

// LIQUID.ADAPTER-2
export async function joinedHelpers () {
  const { outputFiles } = await build({
    entryPoints: [ENTRY], bundle: true, write: false, format: 'esm', target: 'es2020', charset: 'ascii', logLevel: 'silent'
  })
  return withoutExports(outputFiles[0].text).replace(/^\/\/ .*\n/gm, '')
}
