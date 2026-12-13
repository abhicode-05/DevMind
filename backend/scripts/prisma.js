import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { databaseUrl } from '../src/config/database.js'

const require = createRequire(import.meta.url)
const cli = resolve(
  dirname(require.resolve('prisma/package.json')),
  require('prisma/package.json').bin.prisma,
)
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  env: { ...process.env, DATABASE_URL: databaseUrl() },
  stdio: 'inherit',
})
process.exitCode = result.status ?? 1
