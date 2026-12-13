import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { issueSession, closeSessionStore } from '../src/services/sessions.js'
import { database } from '../src/config/database.js'
import { createApp } from '../src/app.js'
import { cacheKey } from '../src/services/cache.js'
import { store } from '../src/services/sessions.js'

test('HTTP resources and PostgreSQL relationships', async (t) => {
  const db = database()
  const user = await db.user.create({
    data: {
      email: randomUUID() + '@integration.invalid',
      displayName: 'Integration test',
      githubId: randomUUID(),
    },
  })
  const cookie = 'devmind_session=' + (await issueSession(user.id))
  const server = createApp('http://localhost', {
    getDatabase: () => db,

    origins: 'http://allowed.test',
  }).listen(0, '127.0.0.1')
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    try {
      await db.user.deleteMany({ where: { id: user.id } })
    } finally {
      await db.$disconnect()
      await closeSessionStore()
    }
  })
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  async function call(method, path, status, data) {
    const response = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-DevMind-Request': '1',
        cookie,
      },
      body: JSON.stringify(data),
    })
    const body = response.status === 204 ? null : await response.json()
    assert.equal(response.status, status, JSON.stringify(body))
    return body
  }

  const repos = '/repositories'
  const repo = await call('POST', repos, 201, {
    owner: 'DevMind',
    name: 'Integration',
  })
  const path = repos + '/' + repo.id
  assert.equal(repo.owner, 'devmind')
  assert.equal((await call('GET', path, 200)).userId, user.id)
  assert.equal((await call('GET', repos + '?limit=1', 200))[0].id, repo.id)
  await call('POST', repos, 409, { owner: 'devmind', name: 'integration' })
  await call('PATCH', path, 400, { userId: randomUUID() })
  await call('GET', repos + '/invalid', 400)
  await call('GET', repos + '?limit=101', 400)
  await call('PATCH', path, 200, { description: 'Updated' })
  const other = await call('POST', repos, 201, {
    owner: 'devmind',
    name: 'another',
  })
  const chat = (await call('GET', path + '/conversations', 200))[0]
  const messages = '/conversations/' + chat.id + '/messages'

  for (const [collection, initial, changes] of [
    [
      path + '/files',
      { path: 'src/a.js', content: 'first' },
      { content: 'updated' },
    ],
    [
      path + '/conversations',
      { title: 'First conversation' },
      { title: 'Updated title' },
    ],
    [messages, { role: 'USER', content: 'hello' }, { content: 'changed' }],
    [
      path + '/reports',
      { title: 'Report', summary: 'first' },
      { summary: 'second' },
    ],
  ]) {
    await t.test('CRUD ' + collection.split('/').pop(), async () => {
      const created = await call('POST', collection, 201, initial)
      const item = collection + '/' + created.id
      assert.ok(
        (await call('GET', collection, 200)).some(
          (row) => row.id === created.id,
        ),
      )
      assert.equal((await call('GET', item, 200)).id, created.id)
      await call('PATCH', item, 200, changes)
      const saved = await call('GET', item, 200)
      for (const [key, value] of Object.entries(changes))
        assert.equal(saved[key], value)
      await call('DELETE', item, 204)
      await call('GET', item, 404)
    })
  }

  const file = await call('POST', path + '/files', 201, {
    path: 'README.md',
    content: 'text',
  })
  await call('POST', path + '/files', 409, {
    path: 'README.md',
    content: 'duplicate',
  })
  await call('GET', repos + '/' + other.id + '/files/' + file.id, 404)
  await call('POST', path + '/files', 400, { path: '../outside', content: '' })
  await call('PATCH', path + '/files/' + file.id, 200, {
    content: 'const inventory = 42',
    commitSha: 'c'.repeat(40),
    language: 'javascript',
  })
  const index = await call('POST', path + '/index', 200, {})
  assert.equal(index.embedded, 1)
  assert.equal((await call('POST', path + '/index', 200, {})).embedded, 0)
  const evidence = await call('POST', path + '/retrieve', 200, {
    question: 'inventory',
  })
  assert.equal(evidence.chunks[0].commit_sha, 'c'.repeat(40))
  const answer = await call('POST', path + '/answer', 200, {
    question: 'inventory',
  })
  assert.equal(answer.citations[0].path, 'README.md')
  assert.equal(answer.citations[0].start_line, 1)
  await t.test('authorized revision caches and import limits', async () => {
    const current = await call('GET',path,200)
    const redis = await store()
    for (const action of ['answer','retrieve']) {
      const key = cacheKey(current,action,{question:'inventory'})
      assert.equal(await redis.exists(key),1)
      assert.equal(await redis.exists(cacheKey({...current,userId:randomUUID()},action,{question:'inventory'})),0)
      assert.deepEqual(await call('POST',path+'/'+action,200,{question:'inventory'}),JSON.parse(await redis.get(key)))
    }
    await call('PATCH',path+'/files/'+file.id,200,{content:'const inventory = 43'})
    const changed=await call('GET',path,200)
    assert.ok(changed.revision>current.revision)
    const fresh=await call('POST',path+'/answer',200,{question:'inventory'})
    assert.match(fresh.citations[0].quote,/43/)
    await call('POST',path+'/files',400,{path:'large.txt',content:'é'.repeat(250001)})
    await call('POST','/import',400,{url:'https://github.com@localhost/private/repo'})
  })
  const turns = await call(
    'POST',
    '/conversations/' + chat.id + '/turns',
    201,
    { content: 'Explain', path: 'README.md' },
  )
  assert.deepEqual(
    turns.map((row) => row.role),
    ['USER', 'ASSISTANT'],
  )
  assert.deepEqual(
    (await call('GET', messages, 200)).map((row) => row.id),
    turns.map((row) => row.id),
  )
  await call('POST', '/conversations/' + chat.id + '/turns', 404, {
    content: 'Explain',
    path: 'missing',
  })
  assert.equal(
    await db.message.count({ where: { conversationId: chat.id } }),
    2,
  )
  await t.test(
    'stream, regenerate, scope, provider failure and rate limit',
    async () => {
      const suffix = '/conversations/' + chat.id + '/stream'
      await call('POST', repos + '/' + other.id + suffix, 404, {
        content: 'inventory',
      })
      const send = async (body) => {
        const response = await fetch(base + path + suffix, {
          method: 'POST',
          headers: {
            cookie,
            'Content-Type': 'application/json',
            'X-DevMind-Request': '1',
          },
          body: JSON.stringify(body),
        })
        assert.match(response.headers.get('content-type'), /text\/event-stream/)
        return (await response.text())
          .trim()
          .split('\n\n')
          .filter((s) => s.startsWith('event:'))
          .map((frame) => {
            const [event, line] = frame.split('\n')
            return { event: event.slice(7), data: JSON.parse(line.slice(6)) }
          })
      }
      const events = await send({ content: 'inventory' })
      assert(events.some((e) => e.event === 'delta'))
      assert.equal(events.at(-1).event, 'done')
      const reply = events.at(-1).data.messages[1]
      assert.equal(reply.citations[0].path, 'README.md')
      const regen = await send({ regenerate: reply.id })
      assert.equal(regen.at(-1).data.messages[0].id, reply.id)
      assert.equal(
        await db.message.count({ where: { conversationId: chat.id } }),
        4,
      )
      const savedUrl = process.env.AI_ENGINE_URL
      try {
        process.env.AI_ENGINE_URL = 'http://127.0.0.1:1'
        assert.equal(
          (await send({ content: 'inventory' })).at(-1).event,
          'error',
        )
        assert.equal(
          await db.message.count({ where: { conversationId: chat.id } }),
          4,
        )
      } finally {
        if (savedUrl) process.env.AI_ENGINE_URL = savedUrl
        else delete process.env.AI_ENGINE_URL
      }
      const savedLimit = process.env.CHAT_REQUESTS_PER_MINUTE
      try {
        process.env.CHAT_REQUESTS_PER_MINUTE = '1'
        await call('POST', path + suffix, 429, { content: 'inventory' })
      } finally {
        if (savedLimit) process.env.CHAT_REQUESTS_PER_MINUTE = savedLimit
        else delete process.env.CHAT_REQUESTS_PER_MINUTE
      }
    },
  )
  await db.indexingJob.create({ data: { repositoryId: repo.id } })
  await db.generatedDocument.create({
    data: { repositoryId: repo.id, title: 'Doc', content: 'Body' },
  })
  await call('POST', path + '/reports', 201, {
    title: 'Saved',
    summary: 'text',
  })
  assert.equal((await call('GET', path + '/documents', 200))[0].title, 'Doc')
  await assert.rejects(
    db.repositoryFile.create({
      data: { repositoryId: randomUUID(), path: 'a', content: '' },
    }),
    { code: 'P2003' },
  )

  const preflight = await fetch(base + repos, {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://allowed.test',
      'Access-Control-Request-Method': 'POST',
    },
  })
  assert.equal(
    preflight.headers.get('access-control-allow-origin'),
    'http://allowed.test',
  )
  const invalid = await fetch(base + repos, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-DevMind-Request': '1',
      cookie,
    },
    body: '{',
  })
  assert.equal(invalid.status, 400)
  assert.equal(
    (await invalid.json()).error.requestId,
    invalid.headers.get('x-request-id'),
  )

  await call('DELETE', path, 204)
  await call('GET', path, 404)
  for (const model of [
    'repositoryFile',
    'conversation',
    'analysisReport',
    'generatedDocument',
    'indexingJob',
  ]) {
    assert.equal(
      await db[model].count({ where: { repositoryId: repo.id } }),
      0,
      model,
    )
  }
  assert.equal(
    await db.message.count({ where: { conversationId: chat.id } }),
    0,
  )
  await db.user.delete({ where: { id: user.id } })
  assert.equal(await db.repository.count({ where: { id: other.id } }), 0)
})
