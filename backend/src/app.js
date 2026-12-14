import express from 'express'
import { deadline } from './config/connections.js'
import helmet from 'helmet'
import { store } from './services/sessions.js'
import { rateLimit } from './middleware/limits.js'
import cors from 'cors'
import { authentication } from './routes/auth.js'
import { authConfig } from './config/auth.js'
import { database } from './config/database.js'
import { handleError, HttpError, requestLog } from './middleware/http.js'
import { apiRouter } from './routes/api.js'

export function createApp(
  aiEngineUrl,
  {
    getDatabase = database,
    auth = authConfig(),
    githubFetch,
    origins = process.env.CORS_ORIGINS || '',
  } = {},
) {
  const app = express()
  if (process.env.RENDER === 'true') app.set('trust proxy', 1)
  app.disable('x-powered-by')
  app.use(helmet({ strictTransportSecurity: auth.secure }))
  app.set('json replacer', (_key, value) =>
    typeof value === 'bigint' ? value.toString() : value,
  )
  const allowed = new Set(
    origins
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )
  if (auth.secure) {
    for (const origin of allowed) {
      if (!origin.startsWith('https://') || origin.includes('*') || new URL(origin).origin !== origin)
        throw Error('CORS_ORIGINS must contain exact HTTPS origins in production.')
    }
    allowed.add(auth.origin)
  }
  app.use(requestLog)
  app.use(
    cors({
      origin: (origin, done) => done(null, allowed.has(origin)),
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  )
  app.get('/api/health', (_req, res) =>
    res.json({ service: 'backend', status: 'ok' }),
  )
  function probeAi(path, timeout) {
    const token = process.env.AI_SERVICE_TOKEN
    return fetch(new URL(path, aiEngineUrl), {
      headers: token ? { Authorization: 'Bearer ' + token } : {},
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
    })
  }
  app.get('/api/health/ai', async (_req, res) => {
    try {
      const response = await probeAi('/health', 3000)
      if (response.ok && (await response.json()).status === 'ok') {
        return res.json({ service: 'ai-engine', status: 'ok' })
      }
    } catch {
      // Connection failures and timeouts share the same public health response.
    }
    res.status(503).json({ service: 'ai-engine', status: 'unavailable' })
  })
  const { router, requireUser } = authentication(getDatabase, auth, githubFetch)
  app.use('/api', (req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.get('Origin')
      if (
        req.get('X-DevMind-Request') !== '1' ||
        (origin && origin !== auth.origin && !allowed.has(origin))
      ) {
        throw new HttpError(403, 'Untrusted write request.')
      }
    }
    next()
  })
  app.use(express.json({ limit: '1mb' }))
  app.get('/api/health/ready', async (_req, res) => {
    try {
      const [, , ai] = await deadline(Promise.all([
        getDatabase().$queryRaw`SELECT 1`,
        store().then((redis) => redis.ping()),
        probeAi('/health/ready', 4000),
      ]))
      if (!ai.ok) throw new Error()
      res.json({ service: 'backend', status: 'ready' })
    } catch {
      res.status(503).json({ service: 'backend', status: 'unavailable' })
    }
  })
  app.use('/api/auth', rateLimit('AUTH_REQUESTS_PER_MINUTE', 120), router)
  app.use('/api', requireUser, apiRouter(getDatabase, githubFetch))
  app.use((_req, _res, next) => next(new HttpError(404, 'Endpoint not found.')))
  app.use(handleError)
  return app
}
