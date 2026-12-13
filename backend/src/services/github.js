import { HttpError } from '../middleware/http.js'

export async function githubProfile(config, code, verifier, send = fetch) {
  const unavailable = () =>
    new HttpError(502, 'GitHub sign-in could not be completed.')
  async function json(url, options) {
    try {
      const response = await send(url, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
      })
      if (!response.ok) throw unavailable()
      return await response.json()
    } catch {
      throw unavailable()
    }
  }
  const token = await json('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.secret,
      redirect_uri: config.callback,
      code,
      code_verifier: verifier,
    }),
  })
  if (
    typeof token.access_token !== 'string' ||
    !token.access_token ||
    token.scope?.trim()
  )
    throw unavailable()
  const data = await json('https://api.github.com/user', {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token.access_token,
      'User-Agent': 'DevMind',
    },
  })
  if (
    !Number.isSafeInteger(data.id) ||
    data.id <= 0 ||
    typeof data.login !== 'string' ||
    !data.login
  )
    throw unavailable()
  return {
    githubId: String(data.id),
    username: data.login,
    displayName: data.name || data.login,
    avatarUrl: data.avatar_url || null,
    profileUrl: 'https://github.com/' + encodeURIComponent(data.login),
    bio: data.bio || null,
  }
}
