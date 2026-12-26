import { writeFile } from 'node:fs/promises'
import { joinedHelpers } from './join-helpers.mjs'

const EMBEDDED = new URL('../src/write/helpers.ts', import.meta.url)

const singleQuoted = text => `'${JSON.stringify(text).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`

await writeFile(EMBEDDED, `export const HELPERS = ${singleQuoted(await joinedHelpers())}\n`)
