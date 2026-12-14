import { createApp } from './app.js'
import { database, connectDatabase } from './config/database.js'
import { aiOrigin, integer, validateRuntime } from './config/connections.js'
import { startJobs, closeJobs } from './services/jobs.js'
import { closeSessionStore } from './services/sessions.js'

validateRuntime()
const port = integer(process.env, 'PORT', process.env.BACKEND_PORT || 4000, 65535)
const app = createApp(aiOrigin())
const db = database()
await connectDatabase(db)
const embedded = process.env.EMBEDDED_WORKER !== 'false'
if (embedded) startJobs(db)
const server = app.listen(port, '0.0.0.0', () =>
  console.log(JSON.stringify({ event: 'listening', port })),
)
server.requestTimeout = 30000
server.headersTimeout = 15000
server.setTimeout(195000)
let closing = false
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    if (closing) return
    closing = true
    console.log(JSON.stringify({event:'api_draining', signal}))
    const timeout = setTimeout(() => server.closeAllConnections(), 195000)
    timeout.unref()
    server.close(async () => {
      clearTimeout(timeout)
      if (embedded) await closeJobs()
      await closeSessionStore()
      await db.$disconnect()
      console.log(JSON.stringify({event:'api_stopped'}))
    })
  })
}
