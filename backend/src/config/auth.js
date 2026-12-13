export function authConfig(env = process.env) {
  const production = env.NODE_ENV === 'production'
  const address = env.APP_ORIGIN || (production ? '' : 'http://localhost:3000')
  const origin = new URL(address)
  if (
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.origin !== address ||
    (production && origin.protocol !== 'https:')
  ) {
    throw Error(
      'APP_ORIGIN must be a canonical origin and use HTTPS in production.',
    )
  }
  return {
    origin: origin.origin,
    secure: origin.protocol === 'https:',
    demo: env.NODE_ENV === 'development' && env.ENABLE_DEMO_LOGIN === 'true',
    clientId: env.GITHUB_CLIENT_ID,
    secret: env.GITHUB_CLIENT_SECRET,
    callback: origin.origin + '/api/auth/github/callback',
  }
}
