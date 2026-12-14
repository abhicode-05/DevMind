import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { databaseUrl } from '../src/config/database.js'
import { managed, migrationUrl } from '../src/config/connections.js'

const require = createRequire(import.meta.url)
const cli = resolve(
  dirname(require.resolve('prisma/package.json')),
  require('prisma/package.json').bin.prisma,
)
const cloud = managed(process.env)
const url = cloud || process.env.DIRECT_URL ? migrationUrl(process.env) : databaseUrl()
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  env: { ...process.env, DATABASE_URL: url },
  stdio: cloud ? 'pipe' : 'inherit',
  timeout: 300000,
})
if (cloud) console.log(JSON.stringify({event:'prisma_migration', success:result.status === 0}))
process.exitCode = result.status ?? 1
