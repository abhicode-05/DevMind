import { createApp } from './app.js'
import { database } from './config/database.js'
import { startJobs, closeJobs } from './services/jobs.js'
import { closeSessionStore } from './services/sessions.js'

const port = Number(process.env.BACKEND_PORT || 4000)
const app = createApp(
  process.env.AI_ENGINE_URL ||
    'http://127.0.0.1:' + (process.env.AI_PORT || 8000),
)
const db = database()
await db.$connect()
const embedded = process.env.EMBEDDED_WORKER !== 'false'
if (embedded) startJobs(db)
const server = app.listen(port, () =>
  console.log(JSON.stringify({ event: 'listening', port })),
)
server.requestTimeout = 30000
server.headersTimeout = 15000
server.setTimeout(195000)
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () =>
    server.close(async () => {
      if (embedded) await closeJobs()
      await closeSessionStore()
      await db.$disconnect()
    }),
  )
