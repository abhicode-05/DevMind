import test from 'node:test'
import assert from 'node:assert/strict'
import { githubUrl } from '../src/validation/resources.js'
import { cacheKey } from '../src/services/cache.js'
import { GitHubHistory } from '../src/services/githubHistory.js'
import { runJob } from '../src/services/jobs.js'

test('import retries transient failures and stops permanently on invalid repositories',async()=>{
  const updates = []
  const db = {indexingJob:{
    updateMany: async ({data})=>{updates.push(data); return {count:1}},
    findUniqueOrThrow: async ()=>({kind:'import',repository:{name:'repo',owner:'org'}}),
  }}
  const job={id:'test',attemptsMade:0,opts:{attempts:3},updateData:async data=>{job.data=data}}
  await assert.rejects(runJob(db,job,async()=>Response.json({},{status:429,headers:{'retry-after':'90'}})))
  assert.equal(updates.at(-1).status,'QUEUED')
  assert.equal(job.data.retryAfter,90)
  await assert.rejects(runJob(db,job,async()=>Response.json({},{status:404})))
  assert.equal(updates.at(-1).status,'FAILED')
  assert.equal(updates.at(-1).activeKey,null)
})

test('GitHub import accepts canonical URLs and rejects alternate authorities, traversal and redirects', async () => {
  assert.deepEqual(githubUrl({ url: 'https://github.com/Org/Repo.git' }), {
    owner: 'org',
    name: 'repo',
  })
  for (const url of [
    'http://github.com/org/name',
    'https://localhost/a/b',
    'https://github.com.evil/a/b',
    'https://github.com/a/..',
    'https://github.com/%2e%2e/x',
    'https://github.com/org/name?url=x',
  ])
    assert.throws(() => githubUrl({ url }))
  const client = new GitHubHistory(
    { owner: 'org', name: 'repo' },
    async (url, options) => {
      assert.equal(options.redirect, 'error')
      return new Response(null, { status: 302 })
    },
  )
  await assert.rejects(client.get('branches'), { status: 502 })
  await assert.rejects(client.get('../../other'), { status: 400 })
})

test('cache identities include model, query, revision, owner and commit', () => {
  const repo = { id: 'one', userId: 'alice', syncedCommit: 'abc', revision: 2 }
  const key = (changes = {}, question = 'sensitive query') =>
    cacheKey({ ...repo, ...changes }, 'answer', { question })
  const initial = key()
  assert.ok(!initial.includes('sensitive query'))
  for (const diff of [
    { userId: 'bob' },
    { id: 'two' },
    { syncedCommit: 'def' },
    { revision: 3 },
  ])
    assert.notEqual(key(diff), initial)
  assert.notEqual(key({}, 'another'), initial)
  const model = process.env.GEMINI_MODEL
  try {
    process.env.GEMINI_MODEL = 'test-model'
    assert.notEqual(key(), initial)
  } finally {
    if (model === undefined) delete process.env.GEMINI_MODEL
    else process.env.GEMINI_MODEL = model
  }
})
