import { createServer } from 'node:http'
import { database, connectDatabase } from './config/database.js'
import { deadline, validateRuntime } from './config/connections.js'
import { startJobs, closeJobs } from './services/jobs.js'
import { closeSessionStore } from './services/sessions.js'

validateRuntime(process.env, true)
const db = database()
await connectDatabase(db)
const worker = startJobs(db)
const active = new Set()
worker.on('active', job => active.add(job.id))
worker.on('completed', job => active.delete(job.id))
worker.on('failed', job => { if (job) active.delete(job.id) })
await deadline(worker.waitUntilReady(), 45000).catch(() => { throw Error('Queue unavailable') })
const server = createServer(async (req, res) => {
  if (req.url !== '/health') return res.writeHead(404).end()
  let ready = false
  try {
    await deadline(Promise.all([db.$queryRaw`SELECT 1`, worker.client.then(client => client.ping())]))
    ready = worker.isRunning()
  } catch {
    ready = false
  }
  res.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({service:'worker',status:ready ? 'ready' : 'unavailable'}))
})
server.listen(4010,'127.0.0.1', () => console.log(JSON.stringify({event:'worker_ready'})))
let closing = false
for (const signal of ['SIGINT','SIGTERM']) {
  process.once(signal, async () => {
    if (closing) return
    closing = true
    console.log(JSON.stringify({event:'worker_draining', signal, active:active.size}))
    server.close()
    // Redis may disappear first during maintenance. Bound reconnects without
    // cutting the normal drain window short for an in-flight indexing task.
    const grace = active.size ? Number(process.env.JOB_TIMEOUT_MS || 300000) + 25000 : 15000
    const watchdog = setTimeout(() => {
      console.error(JSON.stringify({event:'worker_shutdown_timeout', active:active.size}))
      process.exit(1)
    }, grace)
    watchdog.unref()
    try {
      await closeJobs(active.size === 0)
      await closeSessionStore()
      await db.$disconnect()
      console.log(JSON.stringify({event:'worker_stopped'}))
    } catch {
      console.error(JSON.stringify({event:'worker_shutdown_error'}))
      process.exitCode = 1
    }
  })
}
