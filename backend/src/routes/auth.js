import { Router } from 'express'
import { sampleEnabled } from '../services/sample.js'
import { HttpError } from '../middleware/http.js'
import { workspaceUser } from '../services/workspace.js'
import { githubProfile } from '../services/github.js'
import {
  startFlow,
  consumeFlow,
  issueSession,
  revokeSession,
  sessionOwner,
  lifetime,
} from '../services/sessions.js'

const profileFields = {
  id: true,
  githubId: true,
  username: true,
  displayName: true,
  avatarUrl: true,
  profileUrl: true,
  bio: true,
}
function cookies(config) {
  const prefix = config.secure ? '__Host-devmind_' : 'devmind_'
  return {
    session: prefix + 'session',
    flow: prefix + 'flow',
    options: {
      httpOnly: true,
      secure: config.secure,
      sameSite: 'lax',
      path: '/',
    },
  }
}
function read(req, name) {
  const values = (req.headers.cookie || '')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.startsWith(name + '='))
  if (values.length !== 1) return null
  const value = values[0].slice(name.length + 1)
  return /^[\w-]{43}$/.test(value) ? value : null
}

export function authentication(getDatabase, config, send) {
  const router = Router()
  const { session, flow, options } = cookies(config)
  const providers = {
    github: Boolean(config.clientId && config.secret),
    demo: config.demo,
    offline: config.demo && sampleEnabled(),
  }
  async function getUser(req) {
    const id = await sessionOwner(read(req, session))
    if (!id) return null
    const user = await getDatabase().user.findUnique({
      where: { id },
      select: profileFields,
    })
    return user && (user.githubId || config.demo) ? user : null
  }
  async function signIn(req, res, id) {
    await revokeSession(read(req, session))
    res.cookie(session, await issueSession(id), {
      ...options,
      maxAge: lifetime.session * 1000,
    })
  }
  router.get('/me', async (req, res) => {
    const user = await getUser(req)
    res.status(user ? 200 : 401).json({ user, providers })
  })
  router.get('/github', async (req, res) => {
    if (!providers.github)
      throw new HttpError(503, 'GitHub OAuth is not configured.')
    const { state, browser, challenge } = await startFlow()
    res.cookie(flow, browser, { ...options, maxAge: lifetime.state * 1000 })
    const query = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.callback,
      state,
      scope: '',
      code_challenge: challenge,
      code_challenge_method: 'S256',
    })
    res.redirect('https://github.com/login/oauth/authorize?' + query)
  })
  router.get('/github/callback', async (req, res) => {
    if (!providers.github)
      throw new HttpError(503, 'GitHub OAuth is not configured.')
    const verifier = await consumeFlow(req.query.state, read(req, flow))
    res.clearCookie(flow, options)
    if (!verifier)
      throw new HttpError(
        400,
        'Invalid or expired sign-in request. Start sign-in again.',
      )
    if (req.query.error)
      return res.redirect(303, config.origin + '/login?oauth=cancelled')
    if (
      typeof req.query.code !== 'string' ||
      !req.query.code ||
      req.query.code.length > 1024
    )
      throw new HttpError(400, 'Missing or invalid authorization code.')
    let profile
    try {
      profile = await githubProfile(config, req.query.code, verifier, send)
    } catch {
      return res.redirect(303, config.origin + '/login?oauth=failed')
    }
    const user = await getDatabase().user.upsert({
      where: { githubId: profile.githubId },
      create: profile,
      update: profile,
    })
    await signIn(req, res, user.id)
    res.redirect(303, config.origin + '/dashboard')
  })
  router.post('/demo', async (req, res) => {
    if (!config.demo) throw new HttpError(404, 'Endpoint not found.')
    await signIn(req, res, (await workspaceUser(getDatabase())).id)
    res.sendStatus(204)
  })
  router.post('/logout', async (req, res) => {
    await revokeSession(read(req, session))
    res.clearCookie(session, options).clearCookie(flow, options).sendStatus(204)
  })
  return {
    router,
    requireUser: async (req, res, next) => {
      req.user = await getUser(req)
      if (!req.user)
        throw new HttpError(401, 'Sign in to access your workspace.')
      next()
    },
  }
}
