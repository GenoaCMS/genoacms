import { readFile, writeFile } from 'node:fs/promises'

const SOURCE = new URL('../src/helpers/helpers.js', import.meta.url)
const EMBEDDED = new URL('../src/helpers/text.ts', import.meta.url)

const singleQuoted = text => `'${JSON.stringify(text).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`

const source = await readFile(SOURCE, 'utf8')
await writeFile(EMBEDDED, `export const HELPERS = ${singleQuoted(source)}\n`)
