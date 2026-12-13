import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { sampleEnabled } from '../services/sample.js'
import { queueJob } from '../services/jobs.js'
import { HttpError } from '../middleware/http.js'
import { githubUrl } from '../validation/resources.js'
import { pagination } from './resources.js'
import { limitChat } from './chat.js'

export function registerJobs(router) {
  const path = '/repositories/:repositoryId/jobs'
  router.post('/import', limitChat, async (req, res) => {
    const offline = req.body?.sample === true
    if (offline) {
      z.strictObject({sample:z.literal(true)}).parse(req.body)
      if (!sampleEnabled() || req.user.githubId) throw new HttpError(403,'Offline demo is disabled.')
    }
    const source = offline ? {owner:'offline-demo',name:'number-lab-'+randomUUID().slice(0,8),
      sample:true,language:'Python',description:'Offline arithmetic example with two sample commits.'} : githubUrl(req.body)
    const { db, userId } = req.workspace
    const repo = await db.$transaction(async (tx) => {
      const row = await tx.repository.create({
        data: {
          ...source,
          userId,
          conversations: { create: { title: 'Workspace chat' } },
        },
      })
      await queueJob(tx, row, 'import')
      return row
    })
    res.status(202).json(repo)
  })
  router.post(path, limitChat, async (req, res) => {
    const { kind } = z
      .strictObject({ kind: z.enum(['index', 'import']).default('index') })
      .parse(req.body)
    const repo = await req.workspace.repository(req.params.repositoryId)
    if (kind === 'import')
      githubUrl({ url: 'https://github.com/' + repo.owner + '/' + repo.name })
    if (
      kind === 'import' &&
      (await req.workspace.db.repositoryFile.count({
        where: { repositoryId: repo.id },
      }))
    )
      throw new HttpError(409, 'Import requires an empty workspace.')
    res.status(202).json(await queueJob(req.workspace.db, repo, kind))
  })
  router.get(path, async (req, res) => {
    const repo = await req.workspace.repository(req.params.repositoryId)
    const { offset, limit } = pagination.parse(req.query)
    res.json(
      await req.workspace.db.indexingJob.findMany({
        where: { repositoryId: repo.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: offset,
        take: limit,
      }),
    )
  })
  router.delete(path + '/:id', async (req, res) => {
    const { id, repositoryId } = req.params
    const { db, userId } = req.workspace
    const result = await db.indexingJob.updateMany({
      where: {
        id,
        repositoryId,
        repository: { userId },
        status: { in: ['QUEUED', 'RUNNING'] },
      },
      data: {
        status: 'CANCELLED',
        finishedAt: new Date(),
        activeKey: null,
        error: null,
      },
    })
    if (!result.count) throw new HttpError(404, 'No active job was found.')
    res.sendStatus(204)
  })
}
