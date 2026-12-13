import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { request } from 'playwright-core'

test(
  'BullMQ accepts one job per repository, cancels and re-indexes',
  { timeout: 90000 },
  async () => {
    const api = await request.newContext({
      baseURL: process.env.DEVMIND_TEST_URL || 'http://localhost:3000',
      extraHTTPHeaders: { 'X-DevMind-Request': '1' },
    })
    let root
    try {
      assert.equal((await api.post('/api/auth/demo')).status(), 204)
      const created = await api.post('/api/repositories', {
        data: { owner: 'browser-test', name: 'queue-' + randomUUID() },
      })
      assert.equal(created.status(), 201)
      root = '/api/repositories/' + (await created.json()).id
      assert.equal(
        (
          await api.post(root + '/files', {
            data: { path: 'sample.py', content: 'value = 5' },
          })
        ).status(),
        201,
      )
      const start = async () => {
        const response = await api.post(root + '/jobs', {
          data: { kind: 'index' },
        })
        assert.equal(response.status(), 202)
        return response.json()
      }
      const [one, two] = await Promise.all([start(), start()])
      assert.equal(one.id, two.id)
      assert.equal((await api.delete(root + '/jobs/' + one.id)).status(), 204)
      const next = await start()
      assert.notEqual(next.id, one.id)
      for (let attempt = 0; attempt < 50; attempt++) {
        const rows = await (await api.get(root + '/jobs')).json()
        assert.equal(rows.find((r) => r.id === one.id).status, 'CANCELLED')
        const job = rows.find((r) => r.id === next.id)
        assert.notEqual(job.status, 'FAILED', job.error)
        if (job.status === 'COMPLETED') {
          assert.equal(job.progress, 100)
          return
        }
        await wait(1000)
      }
      assert.fail('Queue did not finish')
    } finally {
      if (root) await api.delete(root)
      await api.dispose()
    }
  },
)
