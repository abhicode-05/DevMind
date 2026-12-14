import { Queue, Worker, UnrecoverableError } from 'bullmq'
import { redisOptions } from '../config/connections.js'
import { HttpError } from '../middleware/http.js'
import { GitHubHistory } from './githubHistory.js'
import { withIndex } from './rag.js'
import { cached } from './cache.js'
import { file } from '../validation/resources.js'
import { isOfflineSample, sampleSnapshot } from './sample.js'

const queueName = 'devmind-index'
const pending = { in: ['QUEUED', 'RUNNING'] }
const log = (event) => console.warn(JSON.stringify({ event }))
let queue, worker, timer, draining = false

export async function queueJob(db, repo, kind) {
  const activeKey = repo.id
  const row = await db.indexingJob
    .upsert({
      where: { activeKey },
      update: {},
      create: { repositoryId: repo.id, activeKey, kind },
    })
    .catch(async (error) => {
      if (error.code !== 'P2002') throw error
      return db.indexingJob.findUniqueOrThrow({ where: { activeKey } })
    })
  if (row.kind !== kind)
    throw new HttpError(409, 'Another repository job is already running.')
  return row
}

async function snapshot(repo, progress, send, signal) {
  if (isOfflineSample(repo)) return sampleSnapshot(repo)
  const gh = new GitHubHistory(repo, send, signal)
  const { data: commits } = await gh.get('commits', { per_page: 1 })
  const head = commits[0]?.sha
  const tree = commits[0]?.commit?.tree?.sha
  if (![head, tree].every((s) => /^[a-f0-9]{40}$/.test(s)))
    throw new HttpError(422, 'No default branch commit is available.')
  const { data } = await gh.get('git/trees/' + tree, { recursive: 1 })
  const entries = data.tree.filter(
    (e) =>
      e.type === 'blob' &&
      ['100644', '100755'].includes(e.mode) &&
      !/(^|\/)(node_modules|\.git|\.venv|dist|vendor|__pycache__)\//.test(
        e.path,
      ) &&
      !/(^|\/)(\.env(?:\..*)?|id_rsa|id_ed25519)$|\.(pem|key|p12|pfx|png|jpg|jpeg|gif|pdf|zip|woff2?|ico|mp4)$/i.test(
        e.path,
      ),
  )
  if (
    data.truncated ||
    entries.length > 1000 ||
    entries.some((e) => e.size > 500000) ||
    entries.reduce((sum, e) => sum + e.size, 0) > 8000000
  )
    throw new HttpError(
      422,
      'Import exceeds the 1,000-file, 8 MB repository or 500 KB file limit.',
    )
  const files = []
  for (const entry of entries) {
    signal.throwIfAborted()
    const path = file.shape.path.safeParse(entry.path)
    if (!path.success || path.data !== entry.path)
      throw new HttpError(422, 'Unsupported source path.')
    const content = await cached(
      { ...repo, syncedCommit: head },
      'github-blob',
      entry.sha,
      () => gh.blob(entry.sha),
      7200,
    )
    files.push({
      path: entry.path,
      content,
      repositoryId: repo.id,
      commitSha: head,
    })
    await progress(10 + Math.floor((65 * files.length) / entries.length))
  }
  if (!files.length)
    throw new HttpError(422, 'No supported text files were found.')
  return { head, files }
}

export async function runJob(db, job, send) {
  const id = job.id
  const active = { id, status: pending, activeKey: { not: null } }
  const start = await db.indexingJob.updateMany({
    where: active,
    data: {
      status: 'RUNNING',
      attempts: { increment: 1 },
      startedAt: new Date(),
      progress: 5,
      error: null,
    },
  })
  if (!start.count) return
  const controller = new AbortController()
  const deadline = setTimeout(() => controller.abort(), Number(process.env.JOB_TIMEOUT_MS || 300000))
  const check = setInterval(async () => {
    try {
      if (!(await db.indexingJob.count({ where: active }))) controller.abort()
    } catch {
      controller.abort()
    }
  }, 1000)
  async function progress(value) {
    const updated = await db.indexingJob.updateMany({
      where: active,
      data: { progress: value },
    })
    if (!updated.count) throw new UnrecoverableError('Cancelled')
    await job.updateProgress(value)
  }
  try {
    const row = await db.indexingJob.findUniqueOrThrow({
      where: { id },
      include: { repository: true },
    })
    const repo = row.repository
    const imported =
      row.kind === 'import'
        ? await snapshot(repo, progress, send, controller.signal)
        : null
    await progress(80)
    await withIndex(
      db,
      repo.userId,
      repo.id,
      'index',
      undefined,
      controller.signal,
      async (tx) => {
        const latest = await tx.repository.findUniqueOrThrow({
          where: { id: repo.id },
        })
        if (latest.revision !== repo.revision)
          throw new HttpError(409, 'Repository changed. Start a new job.')
        if (imported) {
          if (
            await tx.repositoryFile.count({ where: { repositoryId: repo.id } })
          )
            throw new HttpError(409, 'Import requires an empty workspace.')
          await tx.repositoryFile.createMany({ data: imported.files })
          await tx.repository.update({
            where: { id: repo.id },
            data: { syncedCommit: imported.head },
          })
        }
      },
      async (tx) => {
        const saved = await tx.indexingJob.updateMany({
          where: active,
          data: {
            activeKey: null,
            status: 'COMPLETED',
            progress: 100,
            finishedAt: new Date(),
          },
        })
        if (!saved.count) throw new UnrecoverableError('Cancelled')
      },
    )
    await job.updateProgress(100)
    console.log(JSON.stringify({ event: 'index_completed', id }))
  } catch (error) {
    const permanent =
      error instanceof UnrecoverableError ||
      (error instanceof HttpError && error.status < 500 && error.status !== 429)
    const retry = !permanent && job.attemptsMade + 1 < job.opts.attempts
    const message =
      error instanceof HttpError
        ? error.message
        : 'Indexing failed. Please retry.'
    await db.indexingJob.updateMany({
      where: active,
      data: retry
        ? { status: 'QUEUED', error: message }
        : {
            status: 'FAILED',
            activeKey: null,
            error: message,
            finishedAt: new Date(),
          },
    })
    console.warn(JSON.stringify({ event: 'index_attempt_failed', id, retry }))
    if (permanent) throw new UnrecoverableError('Indexing stopped')
    if (error.retryAfter) await job.updateData({ retryAfter: error.retryAfter })
    throw new Error('Indexing failed')
  } finally {
    clearInterval(check)
    clearTimeout(deadline)
  }
}

// SQL is the durable outbox. Redis holds only UUIDs, never source or provider keys.
export function startJobs(db, send) {
  draining = false
  const connection = redisOptions().queue
  const retry = connection.retryStrategy
  connection.retryStrategy = attempt => draining ? null : retry(attempt)
  queue = new Queue(queueName, { connection: { ...connection, maxRetriesPerRequest: 1, commandTimeout: 10000 } })
  worker = new Worker(queueName, (job) => runJob(db, job, send), {
    connection: { ...connection, maxRetriesPerRequest: null },
    concurrency: 2,
    settings: {
      backoffStrategy: (attempt, type, error, job) =>
        Math.max(2000 * 2 ** (attempt - 1), (job.data.retryAfter || 0) * 1000),
    },
  })
  worker.on('error', () => log('worker_error'))
  queue.on('error', () => log('queue_error'))
  let busy = false
  async function dispatch() {
    if (busy) return
    busy = true
    try {
      const jobs = await db.indexingJob.findMany({
        where: { activeKey: { not: null }, status: pending },
        orderBy: { updatedAt: 'asc' },
        take: 100,
        select: { id: true },
      })
      for (const { id } of jobs) {
        const task =
          (await queue.getJob(id)) ||
          (await queue.add(
            'index',
            {},
            {
              jobId: id,
              attempts: 3,
              backoff: { type: 'github' },
              removeOnComplete: 100,
              removeOnFail: 100,
            },
          ))
        if ((await task.getState()) === 'failed')
          await db.indexingJob.updateMany({
            where: { id, status: pending },
            data: {
              activeKey: null,
              status: 'FAILED',
              finishedAt: new Date(),
              error: 'Worker stopped. Please retry.',
            },
          })
        else if (jobs.length === 100)
          await db.indexingJob.updateMany({
            where: { id, status: pending },
            data: { updatedAt: new Date() },
          })
      }
    } catch {
      log('job_dispatch_failed')
    } finally {
      busy = false
    }
  }
  timer = setInterval(dispatch, 2000)
  void dispatch()
  return worker
}
export async function closeJobs(idle = false) {
  clearInterval(timer)
  draining = idle
  await worker?.close()
  draining = true
  await queue?.close()
}
