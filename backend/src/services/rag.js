import { HttpError } from '../middleware/http.js'
import { cached } from './cache.js'

const timeout = Number(process.env.AI_REQUEST_TIMEOUT_MS || 90000)

export async function callAi(userId, repositoryId, action, body, signal) {
  const key = process.env.AI_SERVICE_TOKEN
  if (!key) throw new HttpError(503, 'The AI service is not configured.')
  const url = new URL(
    '/v1/repositories/' + repositoryId + '/' + action,
    process.env.AI_ENGINE_URL ||
      'http://127.0.0.1:' + (process.env.AI_PORT || 8000),
  )
  let response
  try {
    response = await fetch(url, {
      method: body ? 'POST' : 'DELETE',
      headers: {
        Authorization: 'Bearer ' + key,
        'X-DevMind-User': userId,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.any([
        AbortSignal.timeout(timeout),
        ...(signal ? [signal] : []),
      ]),
    })
  } catch {
    throw new HttpError(503, 'The AI service is unavailable.')
  }
  if (!response.ok && action.startsWith('tools/') && response.status === 422) {
    const problem = await response.json().catch(() => ({}))
    throw new HttpError(
      422,
      typeof problem.detail === 'string'
        ? problem.detail
        : 'Invalid tool selection.',
    )
  }
  if (!response.ok)
    throw new HttpError(
      response.status === 422 ? 422 : 503,
      response.status === 422
        ? 'Source or question exceeds the index limits.'
        : 'The AI request failed. Please retry.',
    )
  if (action === 'chat') return response.body
  if (response.status === 204) return null
  try { return await response.json() }
  catch { throw new HttpError(502, 'The AI service returned an incomplete response.') }
}

// Serialize snapshots and deletion across backend instances. A failed external deletion
// rolls back the SQL deletion, leaving a retryable repository.
export async function withIndex(
  db,
  userId,
  repositoryId,
  action,
  question,
  signal,
  prepare,
  finish,
) {
  if (action === 'retrieve' || action === 'answer') {
    const repo = await db.repository.findUniqueOrThrow({
      where: { id: repositoryId, userId },
      select: { id: true, userId: true, syncedCommit: true, revision: true },
    })
    return cached(repo, action, question, () =>
      withIndex(
        db,
        userId,
        repositoryId,
        () => callAi(userId, repositoryId, action, question, signal),
        undefined,
        signal,
      ),
    )
  }
  return db.$transaction(
    async (tx) => {
      const owned =
        await tx.$queryRaw`SELECT id FROM "Repository" WHERE id = ${repositoryId}::uuid AND "userId" = ${userId}::uuid FOR UPDATE`
      if (!owned.length) throw new HttpError(404, 'Repository was not found.')
      if (action === 'delete') {
        await callAi(userId, repositoryId, 'index')
        await tx.repository.delete({ where: { id: repositoryId, userId } })
        return
      }
      if (prepare) await prepare(tx)
      const [size] =
        await tx.$queryRaw`SELECT count(*) AS files, COALESCE(sum(octet_length(content)),0) AS bytes
      FROM "RepositoryFile" WHERE "repositoryId" = ${repositoryId}::uuid`
      if (size.files > 1000 || size.bytes > 8000000)
        throw new HttpError(
          422,
          'Repository exceeds the current snapshot limit.',
        )
      const files = await tx.repositoryFile.findMany({
        where: { repositoryId },
        select: { path: true, content: true, language: true, commitSha: true },
      })
      signal?.throwIfAborted()
      const indexed = await callAi(
        userId,
        repositoryId,
        'index',
        {
          files: files.map(({ commitSha, ...file }) => ({
            ...file,
            commit_sha: commitSha,
          })),
        },
        signal,
      )
      signal?.throwIfAborted()
      if (finish) await finish(tx)
      if (typeof action === 'function') return action(tx, files)
      return action === 'index'
        ? indexed
        : callAi(userId, repositoryId, action, question)
    },
    {
      timeout: timeout * 2 + 5000,
      maxWait: 10000,
      ...(prepare ? { isolationLevel: 'Serializable' } : {}),
    },
  )
}
