import { createClient } from 'redis'
import { createHash, randomBytes } from 'node:crypto'
import { HttpError } from '../middleware/http.js'

export const randomToken = () => randomBytes(32).toString('base64url')
export const digest = (value) =>
  createHash('sha256').update(value).digest('base64url')
export const lifetime = { session: 8 * 3600, state: 600 }
let client, connecting
export async function store() {
  if (!client) {
    client = createClient({
      url: process.env.REDIS_URL || 'redis://localhost:6379',
      disableOfflineQueue: true,
      socket: { connectTimeout: 3000, reconnectStrategy: false },
    })
    client.on('error', () =>
      console.error(JSON.stringify({ event: 'redis_connection_error' })),
    )
  }
  if (!client.isOpen) {
    connecting ??= client.connect().catch(() => {
      throw new HttpError(503, 'Session storage is temporarily unavailable.')
    }).finally(() => {
      connecting = undefined
    })
    await connecting
  } else if (connecting) await connecting
  return client
}
const key = (type, token) => 'devmind:auth:' + type + ':' + digest(token)
export async function issueSession(userId) {
  const token = randomToken()
  await (
    await store()
  ).set(key('session', token), userId, { EX: lifetime.session })
  return token
}
export async function sessionOwner(token) {
  return token ? (await store()).get(key('session', token)) : null
}
export async function revokeSession(token) {
  if (token) await (await store()).del(key('session', token))
}
export async function startFlow() {
  const state = randomToken(),
    browser = randomToken(),
    verifier = randomToken()
  await (
    await store()
  ).set(key('state', state + '.' + browser), verifier, { EX: lifetime.state })
  return { state, browser, challenge: digest(verifier) }
}
export async function consumeFlow(state, browser) {
  if (!browser || typeof state !== 'string' || !/^[\w-]{43}$/.test(state))
    return null
  return (await store()).getDel(key('state', state + '.' + browser))
}
export async function closeSessionStore() {
  if (client?.isOpen) await client.quit()
}
