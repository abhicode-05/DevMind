import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomInt } from 'node:crypto'
import { createApp } from '../src/app.js'
import { authConfig } from '../src/config/auth.js'
import { database } from '../src/config/database.js'
import { digest, closeSessionStore } from '../src/services/sessions.js'

test('OAuth session lifecycle and workspace ownership', async (t) => {
  const config = authConfig({
    NODE_ENV: 'production',
    ENABLE_DEMO_LOGIN: 'true',
    APP_ORIGIN: 'https://devmind.example',
    GITHUB_CLIENT_ID: 'test-client',
    GITHUB_CLIENT_SECRET: 'server-only-test-secret',
  })
  assert.equal(config.demo, false)
  assert.throws(() =>
    authConfig({
      NODE_ENV: 'production',
      APP_ORIGIN: 'http://devmind.example',
    }),
  )
  const db = database()
  const first = randomInt(1000000000000, 2000000000000),
    second = first + 1
  let githubId = first,
    login = 'example-user',
    challenge,
    exchanges = 0
  async function provider(url, options) {
    if (url === 'https://github.com/login/oauth/access_token') {
      exchanges++
      assert.equal(options.body.get('client_secret'), config.secret)
      assert.equal(digest(options.body.get('code_verifier')), challenge)
      return Response.json({ access_token: 'provider-token', scope: '' })
    }
    assert.equal(url, 'https://api.github.com/user')
    assert.equal(options.headers.Authorization, 'Bearer provider-token')
    return Response.json({
      id: githubId,
      login,
      name: 'Dev User',
      avatar_url: 'https://avatars.githubusercontent.com/u/1',
      bio: 'Developer',
    })
  }
  const server = createApp('http://localhost', {
    auth: config,
    githubFetch: provider,
  }).listen(0, '127.0.0.1')
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    try {
      await db.user.deleteMany({
        where: { githubId: { in: [String(first), String(second)] } },
      })
    } finally {
      await db.$disconnect()
      await closeSessionStore()
    }
  })
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  const call = (path, cookie = '', method = 'GET', body) =>
    fetch(base + path, {
      redirect: 'manual',
      method,
      headers: {
        cookie,
        'X-DevMind-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
  async function start() {
    const res = await call('/auth/github')
    const url = new URL(res.headers.get('location'))
    assert.equal(url.origin, 'https://github.com')
    assert.equal(url.searchParams.get('scope'), '')
    assert.equal(url.searchParams.get('redirect_uri'), config.callback)
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
    challenge = url.searchParams.get('code_challenge')
    return {
      flow: res.headers.getSetCookie()[0].split(';')[0],
      callback:
        '/auth/github/callback?code=test-code&state=' +
        url.searchParams.get('state'),
    }
  }
  async function authorize(previous = '') {
    const { flow, callback } = await start()
    assert.equal((await call(callback)).status, 400)
    assert.equal((await call(callback + 'invalid', flow)).status, 400)
    const res = await call(
      callback,
      [flow, previous].filter(Boolean).join('; '),
    )
    assert.equal(res.status, 303)
    assert.equal(res.headers.get('location'), config.origin + '/dashboard')
    const cookie = res.headers
      .getSetCookie()
      .find((c) => c.startsWith('__Host-devmind_session='))
    assert.match(cookie, /HttpOnly/)
    assert.match(cookie, /Secure/)
    assert.match(cookie, /SameSite=Lax/)
    assert.equal((await call(callback, flow)).status, 400)
    return cookie.split(';')[0]
  }
  assert.equal((await call('/repositories')).status, 401)
  assert.equal((await call('/auth/demo', '', 'POST', {})).status, 404)
  const alice = await authorize()
  const profile = await (await call('/auth/me', alice)).json()
  assert.equal(profile.user.githubId, String(first))
  assert.equal(profile.user.bio, 'Developer')
  assert.equal(JSON.stringify(profile).includes('provider-token'), false)
  const repo = await (
    await call('/repositories', alice, 'POST', {
      owner: 'example',
      name: 'private-workspace',
    })
  ).json()
  const path = '/repositories/' + repo.id
  const chat = (await (await call(path + '/conversations', alice)).json())[0]
  githubId = second
  const bob = await authorize()
  assert.deepEqual(await (await call('/repositories', bob)).json(), [])
  for (const suffix of [
    '',
    '/files',
    '/reports',
    '/documents',
    '/conversations',
  ]) {
    assert.equal((await call(path + suffix, bob)).status, 404)
  }
  for (const action of ['index', 'retrieve', 'answer']) {
    assert.equal(
      (await call(path + '/' + action, bob, 'POST', { question: 'inventory' }))
        .status,
      404,
    )
  }
  const streamPath = path + '/conversations/' + chat.id + '/stream'
  assert.equal(
    (await call(streamPath, bob, 'POST', { content: 'inventory' })).status,
    404,
  )
  assert.equal(
    (await call(streamPath, '', 'POST', { content: 'inventory' })).status,
    401,
  )
  assert.equal((await call(path, bob, 'DELETE')).status, 404)
  assert.equal(
    (await call('/conversations/' + chat.id + '/messages', bob)).status,
    404,
  )
  assert.equal(
    (
      await call('/conversations/' + chat.id + '/turns', bob, 'POST', {
        content: 'hello',
      })
    ).status,
    404,
  )
  assert.equal(
    (
      await fetch(base + '/auth/logout', {
        method: 'POST',
        headers: { cookie: alice },
      })
    ).status,
    403,
  )
  githubId = first
  login = 'renamed-user'
  const rotated = await authorize(alice)
  assert.equal((await call('/auth/me', alice)).status, 401)
  const renamed = (await (await call('/auth/me', rotated)).json()).user
  assert.equal(renamed.id, profile.user.id)
  assert.equal(renamed.username, login)
  assert.equal((await call(path, rotated)).status, 200)
  assert.equal((await call('/auth/logout', rotated, 'POST')).status, 204)
  assert.equal((await call(path, rotated)).status, 401)
  assert.equal(exchanges, 3)
})
