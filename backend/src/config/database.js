import { PrismaClient } from '@prisma/client'

export function databaseUrl(env = process.env) {
  if (env.DATABASE_URL) return env.DATABASE_URL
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
