import { randomUUID } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { setTimeout as sleep } from 'node:timers/promises'
import { Queue, Worker } from 'bullmq'
import { PrismaClient } from '@prisma/client'
import { database } from '../src/config/database.js'
import { deadline, migrationUrl, redisOptions } from '../src/config/connections.js'
import { closeSessionStore, store } from '../src/services/sessions.js'

async function check(label, fn) {
  try {
    await deadline(fn(), 60000)
    console.log(label, 'passed')
  } catch {
    console.error(label, 'failed. Check endpoint, permissions, quotas and network.')
    process.exitCode = 1
  }
}

async function sql(db) {
  try {
    const [row] = await db.$queryRaw`SELECT 1 AS value, current_database() AS db`
    assert.equal(row.value, 1)
    assert.ok(row.db)
  } finally { await db.$disconnect() }
}

async function redis() {
  const name = 'devmind-probe-' + randomUUID()
  const connection = redisOptions().queue
  const queue = new Queue(name, { connection: { ...connection, maxRetriesPerRequest: 1, commandTimeout: 8000 } })
  queue.on('error', () => {})
  let worker
  try {
    const cache = await store()
    assert.equal(await cache.ping(), 'PONG')
    await cache.set(name, 'ok', { EX: 60 })
    assert.equal(await cache.getDel(name), 'ok')
    assert.equal(await cache.eval('return 1'), 1)
    const info = await cache.info('memory')
    if (/^maxmemory_policy:/m.test(info)) assert.match(info, /^maxmemory_policy:noeviction\s*$/m)
    const options = { jobId: randomUUID(), attempts: 2, backoff: {type:'fixed',delay:300} }
    const task = await queue.add('test', {}, options)
    await queue.add('test', {}, options)
    assert.equal(await queue.getWaitingCount(), 1)
    let calls = 0
    worker = new Worker(name, async job => {
      await job.updateProgress(50)
      if (++calls === 1) throw Error('Deliberate transient probe failure')
      await job.updateProgress(100)
      return 'ok'
    }, {connection: { ...connection, maxRetriesPerRequest: null }})
    worker.on('error', () => {})
    for (let i = 0; i < 60 && await task.getState() !== 'completed'; i++) await sleep(400)
    const result = await queue.getJob(task.id)
    assert.equal(result.returnvalue, 'ok')
    assert.equal(result.progress, 100)
    assert.equal(result.attemptsMade, 2)
    assert.equal(calls, 2)
    await sleep(500)
    const wake = await queue.add('wake', {})
    for (let i = 0; i < 20 && await wake.getState() !== 'completed'; i++) await sleep(400)
    assert.equal(await wake.getState(), 'completed')
    assert.equal(await queue.getCompletedCount(), 2)
  } finally {
    await worker?.close(true)
    try { await queue.obliterate({ force: true }) }
    finally { await Promise.all([queue.close(), closeSessionStore()]) }
  }
}

const watchdog = setTimeout(() => process.exit(1), 130000)
watchdog.unref()
if (process.argv[2] === 'direct') {
  await check('Direct SQL', () => sql(new PrismaClient({datasourceUrl: migrationUrl(process.env)})))
} else {
  await check('Runtime SQL', () => sql(database()))
  await check('Redis sessions, Lua and BullMQ', redis)
}
