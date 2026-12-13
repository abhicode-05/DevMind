import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createHash, randomUUID } from 'node:crypto'
import { createApp } from '../src/app.js'
import { database } from '../src/config/database.js'
import { issueSession, closeSessionStore } from '../src/services/sessions.js'

test('authenticated GitHub history, comparison, patch review and incremental updates', async (t) => {
  const db = database(),
    user = await db.user.create({ data: { displayName: 'History test' } })
  const cookie = 'devmind_session=' + (await issueSession(user.id))
  const base = 'a'.repeat(40),
    target = 'b'.repeat(40),
    old = 'old\n',
    content = 'new\n'
  const blob = (s) =>
    createHash('sha1')
      .update('blob ' + Buffer.byteLength(s) + '\0' + s)
      .digest('hex')
  let mode = 'normal'
  const patch = '@@ -1 +1 @@\n-old\n+new'
  const entry = {
    filename: 'new.js',
    previous_filename: 'old.js',
    status: 'renamed',
    additions: 1,
    deletions: 1,
    sha: blob(content),
    patch,
  }
  const send = async (url) => {
    assert.equal(url.origin, 'https://api.github.com')
    const path = url.pathname.slice('/repos/test/history/'.length)
    if (mode === 'rate')
      return Response.json(
        { message: 'secondary rate limit' },
        { status: 403, headers: { 'retry-after': '45' } },
      )
    if (mode === 'missing')
      return Response.json({ message: 'Not found' }, { status: 404 })
    if (path === 'branches')
      return Response.json([
        { name: 'feature/example', commit: { sha: target } },
      ])
    if (path === 'commits') {
      assert.equal(url.searchParams.get('page'), '2')
      assert.equal(url.searchParams.get('sha'), 'feature/example')
      return Response.json(
        [
          {
            sha: target,
            commit: {
              message: 'Change',
              author: { name: 'Ana' },
              committer: { name: 'Lee' },
            },
            parents: [{ sha: base }],
          },
        ],
        { headers: { link: '<https://api.github.com/next>; rel="next"' } },
      )
    }
    if (path.startsWith('compare/')) {
      assert.equal(url.searchParams.get('page'), '1')
      let files = [
        entry,
        {
          filename: 'removed.txt',
          status: 'removed',
          sha: blob(old),
          additions: 0,
          deletions: 1,
        },
      ]
      if (mode === 'cap')
        files = Array.from({ length: 300 }, (_, i) => ({
          ...entry,
          filename: 'f' + i,
        }))
      return Response.json({
        base_commit: { sha: base },
        merge_base_commit: { sha: base },
        status: 'ahead',
        ahead_by: 1,
        behind_by: 0,
        files,
      })
    }
    if (path.startsWith('contents/'))
      return Response.json({ type: 'file', sha: blob(old) })
    if (path === 'git/blobs/' + blob(content))
      return Response.json({
        sha: blob(content),
        size: 4,
        encoding: 'base64',
        content: Buffer.from(content).toString('base64'),
      })
    throw Error('Unexpected request ' + path)
  }
  const repo = await db.repository.create({
    data: {
      userId: user.id,
      owner: 'test',
      name: 'history',
      files: {
        create: [
          { path: 'old.js', content: 'local edit' },
          { path: 'removed.txt', content: old },
          { path: 'unchanged.js', content: 'keep', commitSha: base },
        ],
      },
    },
  })
  const server = createApp('http://unused', {
    getDatabase: () => db,
    githubFetch: send,
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    try {
      await db.user.delete({ where: { id: user.id } })
    } finally {
      await db.$disconnect()
      await closeSessionStore()
    }
  })
  const origin = 'http://127.0.0.1:' + server.address().port
  const root = origin + '/api/repositories/' + repo.id + '/git/'
  const get = (path) => fetch(root + path, { headers: { cookie } })
  const post = (action) =>
    fetch(root + action, {
      method: 'POST',
      headers: {
        cookie,
        'Content-Type': 'application/json',
        'X-DevMind-Request': '1',
      },
      body: JSON.stringify({ base, target }),
    })
  assert.equal((await fetch(root + 'branches')).status, 401)
  assert.equal(
    (
      await fetch(
        origin + '/api/repositories/' + randomUUID() + '/git/branches',
        { headers: { cookie } },
      )
    ).status,
    404,
  )
  assert.equal(
    (await (await get('branches')).json()).items[0].name,
    'feature/example',
  )
  const page = await (
    await get('commits?branch=feature%2Fexample&page=2')
  ).json()
  assert.equal(page.more, true)
  assert.equal(page.items[0].committer, 'Lee')
  assert.equal((await get('compare?base=no&target=no')).status, 400)
  const query = 'compare?base=' + base + '&target=' + target
  mode = 'rate'
  const limited = await get(query)
  assert.equal(limited.status, 429)
  assert.equal(limited.headers.get('retry-after'), '45')
  mode = 'missing'
  assert.equal((await get(query)).status, 404)
  mode = 'cap'
  assert.equal((await post('reindex')).status, 409)
  mode = 'normal'
  const comparison = await (await get(query)).json()
  assert.equal(comparison.incomplete, true)
  assert.equal(comparison.files[0].patch, patch)
  const summary = await post('summary')
  assert.equal(summary.status, 200)
  assert.equal((await summary.json()).partial, true)
  assert.equal((await post('reindex')).status, 409)
  assert.equal(
    await db.repositoryFile.count({ where: { repositoryId: repo.id } }),
    3,
  )
  await db.repositoryFile.update({
    where: { repositoryId_path: { repositoryId: repo.id, path: 'old.js' } },
    data: { content: old },
  })
  const updated = await post('reindex')
  assert.equal(updated.status, 200, await updated.text())
  const rows = await db.repositoryFile.findMany({
    where: { repositoryId: repo.id },
    orderBy: { path: 'asc' },
  })
  assert.deepEqual(
    rows.map((r) => [r.path, r.content, r.commitSha]),
    [
      ['new.js', content, target],
      ['unchanged.js', 'keep', base],
    ],
  )
  assert.equal((await (await post('reindex')).json()).alreadySynced, true)
  const deletion = await fetch(root.replace(/\/git\/$/, ''), {
    method: 'DELETE',
    headers: { cookie, 'X-DevMind-Request': '1' },
  })
  assert.equal(deletion.status, 204)
})
