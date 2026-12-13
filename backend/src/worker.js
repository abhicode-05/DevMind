import { createServer } from 'node:http'
import { database } from './config/database.js'
import { startJobs, closeJobs } from './services/jobs.js'
import { closeSessionStore } from './services/sessions.js'

const db = database()
await db.$connect()
const worker = startJobs(db)
await worker.waitUntilReady()
const server = createServer(async (req, res) => {
  if (req.url !== '/health') return res.writeHead(404).end()
  let ready = false
  try {
    await Promise.all([db.$queryRaw`SELECT 1`, worker.client.then(client => client.ping())])
    ready = worker.isRunning()
  } catch {
    ready = false
  }
  res.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({service:'worker',status:ready ? 'ready' : 'unavailable'}))
})
server.listen(4010,'127.0.0.1')
for (const signal of ['SIGINT','SIGTERM']) {
  process.once(signal, async () => {
    server.close()
    await closeJobs()
    await closeSessionStore()
    await db.$disconnect()
  })
}
