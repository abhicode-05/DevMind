import { limitChat, streamChat } from '../controllers/chat.js'
import { withIndex } from '../services/rag.js'
import { Router } from 'express'
import { dependencies } from '../controllers/dependencies.js'
import { registerTools } from '../controllers/tools.js'
import { registerHistory } from '../controllers/history.js'
import { registerJobs } from '../controllers/jobs.js'
import { rateLimit } from '../middleware/limits.js'
import { controller, addTurn } from '../controllers/resources.js'
import * as schemas from '../validation/resources.js'
import { WorkspaceService } from '../services/workspace.js'

export function apiRouter(getDatabase, githubFetch) {
  const router = Router()
  router.use(rateLimit('API_REQUESTS_PER_MINUTE', 300))
  router.use(async (req, res, next) => {
    const db = getDatabase()
    req.workspace = new WorkspaceService(db, req.user.id)
    next()
  })
  for (const name of ['id', 'repositoryId', 'conversationId']) {
    router.param(name, (req, res, next, value) => {
      schemas.identifier.parse(value)
      next()
    })
  }
  router.post(
    '/repositories/:repositoryId/conversations/:conversationId/stream',
    limitChat,
    streamChat,
  )
  registerJobs(router)
  registerTools(router)
  registerHistory(router, githubFetch)
  router.get(
    '/repositories/:repositoryId/dependencies',
    rateLimit('GRAPH_REQUESTS_PER_MINUTE', 12),
    dependencies,
  )
  for (const action of ['index', 'retrieve', 'answer']) {
    router.post(
      '/repositories/:repositoryId/' + action,
      limitChat,
      async (req, res) => {
        const input =
          action === 'index' ? undefined : schemas.question.parse(req.body)
        res.json(
          await withIndex(
            getDatabase(),
            req.user.id,
            req.params.repositoryId,
            action,
            input,
          ),
        )
      },
    )
  }
  const collections = [
    ['/repositories', 'repositories', schemas.repository],
    ['/repositories/:repositoryId/files', 'files', schemas.file],
    [
      '/repositories/:repositoryId/conversations',
      'conversations',
      schemas.conversation,
    ],
    ['/conversations/:conversationId/messages', 'messages', schemas.message],
    ['/repositories/:repositoryId/reports', 'reports', schemas.report],
  ]
  for (const [path, type, schema] of collections) {
    const handlers = controller(type, schema)
    router.route(path).get(handlers.list).post(handlers.create)
    router
      .route(path + '/:id')
      .get(handlers.get)
      .patch(handlers.update)
      .delete(handlers.remove)
  }
  router.get(
    '/repositories/:repositoryId/documents',
    controller('documents').list,
  )
  router.post('/conversations/:conversationId/turns', limitChat, addTurn)
  return router
}
