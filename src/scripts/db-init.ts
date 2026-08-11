import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { closePool, query } from '../lib/db/pool'
import { loadEnv } from '../lib/env'

loadEnv()

async function main() {
  const __filename = fileURLToPath(import.meta.url)
  const __dirname = dirname(__filename)
  const schemaPath = resolve(__dirname, '../lib/db/schema.sql')
  const schema = await readFile(schemaPath, 'utf8')

  await query(schema)
  console.log('Database schema initialized.')
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await closePool()
  })
