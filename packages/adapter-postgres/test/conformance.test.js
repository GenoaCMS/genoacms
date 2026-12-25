import { describe, it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { runDatabaseConformance } from '@genoacms/conformance'
import runtime from '../src/runtime.js'
import { collection, recreateConformanceTable } from './fixture.js'

/** Against a real Postgres: opt-in with GENOACMS_TEST_POSTGRES=1; the connection comes from the PG* variables. */
if (process.env.GENOACMS_TEST_POSTGRES === '1') {
  const connection = {
    host: process.env.PGHOST,
    port: process.env.PGPORT === undefined ? undefined : Number(process.env.PGPORT),
    database: process.env.PGDATABASE,
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD
  }
  await recreateConformanceTable(connection)
  const database = runtime.create(connection, { name: 'conformance', resources: ['postgres'] })
  describe('CONTRACT.DATABASE-2, CONTRACT.DATABASE-3, CONTRACT.DATABASE-4, CONTRACT.DATABASE-5, CONTRACT.DATABASE-6, CONTRACT.DATABASE-7, CONTRACT.DATABASE-8, CONTRACT.DATABASE-9, CONTRACT.DATABASE-10, CONTRACT.DATABASE-12, CONTRACT.DATABASE-13: Postgres conformance', () => {
    runDatabaseConformance(database, { collection, prefix: `conformance-${randomUUID()}` })

    it('CONTRACT.DATABASE-13: a text column is searched on a real Postgres', async () => {
      const run = `search-${randomUUID()}`
      const created = []
      const titled = async (title) => {
        const { reference } = await database.createDocument(collection, { run, title })
        created.push(reference)
        return reference.id
      }
      try {
        const found = await titled('50%_\\ Hello')
        await titled('50 Hello')
        const { documents } = await database.getCollection(collection, {
          where: [{ field: 'run', operator: '==', value: run }],
          search: [{ field: 'title', text: '%_\\ hel' }]
        })
        expect(documents.map(document => document.reference.id)).toEqual([found])
      } finally {
        await Promise.all(created.map(async reference => await database.deleteDocument(reference)))
      }
    })
  })
} else {
  describe.skip('Postgres conformance (set GENOACMS_TEST_POSTGRES=1)', () => { it('runs against a real Postgres', () => {}) })
}
