import pg from 'pg'
import type { PoolClient, QueryResultRow } from 'pg'

const { Pool } = pg

let pool: pg.Pool | undefined

export function getPool() {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL ?? 'postgresql://omicsone:omicsone@localhost:5432/omicsone'

    pool = new Pool({ connectionString })
  }

  return pool
}

export async function query<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []) {
  return getPool().query<T>(text, params)
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>) {
  const client = await getPool().connect()

  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function closePool() {
  if (pool) {
    await pool.end()
    pool = undefined
  }
}
