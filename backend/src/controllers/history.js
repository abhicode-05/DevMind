import { createHash } from 'node:crypto'
import { cached } from '../services/cache.js'
import { z } from 'zod'
import { HttpError } from '../middleware/http.js'
import { GitHubHistory } from '../services/githubHistory.js'
import { isOfflineSample, sampleHistory } from '../services/sample.js'
import { callAi, withIndex } from '../services/rag.js'
import { limitChat } from './chat.js'
import { file } from '../validation/resources.js'

const revision = z.string().regex(/^[0-9a-f]{40}$/, 'Select a full commit SHA.')
const pair = z.strictObject({ base: revision, target: revision })
const paging = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
})
const historyPage = paging.extend({
  branch: z.string().min(1).max(255).optional(),
})
const supported = new Set([
  'added',
  'removed',
  'modified',
  'renamed',
  'copied',
  'changed',
])
function blobId(text) {
  const bytes = Buffer.from(text)
  return createHash('sha1')
    .update('blob ' + bytes.length + '\0')
    .update(bytes)
    .digest('hex')
}

async function updateIndex(req, gh, comparison, repo) {
  const { base, target, files } = comparison
  if (
    comparison.status !== 'ahead' ||
    comparison.mergeBase !== base ||
    comparison.fileLimit
  )
    throw new HttpError(
      409,
      'Updating requires a forward comparison with a complete changed-file list.',
    )
  if (repo.syncedCommit && ![base, target].includes(repo.syncedCommit))
    throw new HttpError(409, 'Choose the last synchronized commit as the base.')
  if (repo.syncedCommit === target)
    return { commit: target, alreadySynced: true }

  const changes = [],
    existing = new Map(
      (
        await req.workspace.db.repositoryFile.findMany({
          where: { repositoryId: repo.id },
          select: { path: true, content: true },
        })
      ).map((row) => [row.path, row.content]),
    )
  const checked = new Map()
  const check = (path) => checked.set(path, existing.get(path))
  let bytes = 0
  for (const item of files) {
    if (!supported.has(item.status))
      throw new HttpError(422, 'Unsupported changed-file type.')
    file.shape.path.parse(item.path)
    if (item.previous) file.shape.path.parse(item.previous)
    const oldPath = item.status === 'renamed' ? item.previous : item.path
    if (!oldPath) throw new HttpError(422, 'Missing rename information.')
    check(oldPath)
    check(item.path)
    if (
      existing.has(item.path) &&
      (['added', 'copied'].includes(item.status) || oldPath !== item.path)
    )
      throw new HttpError(
        409,
        'A destination conflicts with a stored file: ' + item.path,
      )
    if (existing.has(oldPath)) {
      const { data } = await gh.get(
        'contents/' + oldPath.split('/').map(encodeURIComponent).join('/'),
        { ref: base },
      )
      if (data.type !== 'file' || data.sha !== blobId(existing.get(oldPath)))
        throw new HttpError(
          409,
          'Stored source differs from the selected base: ' + oldPath,
        )
    }
    const content = item.status === 'removed' ? null : await gh.blob(item.sha)
    bytes += Buffer.byteLength(content || '')
    if (bytes > 8000000)
      throw new HttpError(422, 'Changed text exceeds the index limit.')
    changes.push({ path: item.path, oldPath, content })
  }
  const indexed = await withIndex(
    req.workspace.db,
    req.user.id,
    repo.id,
    'index',
    undefined,
    undefined,
    async (tx) => {
      const latest = await tx.repository.findUniqueOrThrow({
        where: { id: repo.id },
      })
      if (
        latest.syncedCommit !== repo.syncedCommit ||
        latest.owner !== repo.owner ||
        latest.name !== repo.name
      )
        throw new HttpError(
          409,
          'Repository changed during synchronization. Refresh and retry.',
        )
      const current = await tx.repositoryFile.findMany({
        where: { repositoryId: repo.id, path: { in: [...checked.keys()] } },
      })
      const byPath = new Map(current.map((f) => [f.path, f.content]))
      for (const [path, content] of checked)
        if (byPath.get(path) !== content)
          throw new HttpError(
            409,
            'Source changed during synchronization. Refresh and retry.',
          )
      for (const { path, oldPath, content } of changes) {
        if (oldPath !== path || content === null)
          await tx.repositoryFile.deleteMany({
            where: { repositoryId: repo.id, path: oldPath },
          })
        if (content !== null)
          await tx.repositoryFile.upsert({
            where: { repositoryId_path: { repositoryId: repo.id, path } },
            update: { content, commitSha: target },
            create: { repositoryId: repo.id, path, content, commitSha: target },
          })
      }
      await tx.repository.update({
        where: { id: repo.id },
        data: { syncedCommit: target },
      })
    },
  )
  return { commit: target, changed: changes.length, indexed }
}

export function registerHistory(router, send) {
  const root = '/repositories/:repositoryId/git/'
  async function context(req) {
    const repo = await req.workspace.repository(req.params.repositoryId)
    return { repo, gh: isOfflineSample(repo) ? sampleHistory : new GitHubHistory(repo, send) }
  }
  for (const kind of ['commits', 'branches'])
    router.get(root + kind, async (req, res) => {
      const { gh } = await context(req)
      const { page, branch } = (
        kind === 'commits' ? historyPage : paging
      ).parse(req.query)
      res.json(await gh.list(kind, page, branch))
    })
  for (const action of ['compare', 'summary', 'reindex']) {
    const route = router.route(root + action)
    const handler = async (req, res) => {
      const { repo, gh } = await context(req)
      const { base, target } = pair.parse(
        action === 'compare' ? req.query : req.body,
      )
      const comparison = await gh.compare(base, target)
      if (action === 'compare') return res.json(comparison)
      if (action === 'reindex' && isOfflineSample(repo))
        throw new HttpError(409,'The offline sample already contains its latest revision.')
      if (action === 'reindex')
        return res.json(await updateIndex(req, gh, comparison, repo))
      let remaining = 64000
      let partial = comparison.incomplete
      const patches = []
      for (const f of comparison.files) {
        const patch = f.patch.slice(0, remaining)
        if (patch.length < f.patch.length) partial = true
        if (patch) patches.push({ path: f.path, patch })
        remaining -= patch.length
      }
      if (!patches.length)
        throw new HttpError(422, 'No patch evidence is available to summarize.')
      res.json(
        await cached(repo,'commit-summary',{base,target,patches,partial},()=>callAi(req.user.id, repo.id, 'commit-summary', {
          patches,
          partial,
        })),
      )
    }
    if (action === 'compare') route.get(handler)
    else route.post(limitChat, handler)
  }
}
