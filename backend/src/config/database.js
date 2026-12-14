import { PrismaClient } from '@prisma/client'
import { managed, postgresUrl } from './connections.js'

export function databaseUrl(env = process.env) {
  if (managed(env) || env.DATABASE_URL) return postgresUrl(env)
  const password = env.PGPASSWORD || env.POSTGRES_PASSWORD
  if (!password)
    throw Error('Configure DATABASE_URL or PostgreSQL connection settings.')
  const url = new URL('postgresql://localhost')
  url.hostname = env.PGHOST || 'localhost'
  url.port = env.PGPORT || '5432'
  url.username = encodeURIComponent(
    env.PGUSER || env.POSTGRES_USER || 'devmind',
  )
  url.password = encodeURIComponent(password)
  url.pathname =
    '/' + encodeURIComponent(env.PGDATABASE || env.POSTGRES_DB || 'devmind')
  return url.href
}

let client
export async function connectDatabase(db) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await db.$connect()
      return
    } catch {
      if (attempt === 3) throw Error('PostgreSQL connection failed after four attempts')
      await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt))
    }
  }
}
export function database() {
  if (!client) {
    const url = new URL(databaseUrl())
    for (const [key, value] of Object.entries({
      connection_limit: process.env.DB_POOL_SIZE || '10',
      pool_timeout: '10',
      connect_timeout: '5',
    }))
      if (!url.searchParams.has(key)) url.searchParams.set(key, value)
    client = new PrismaClient({ datasourceUrl: url.href })
  }
  return client
}
export const workspaceEmail = 'workspace@devmind.local'
