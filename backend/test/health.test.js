import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { createApp } from '../src/app.js'

test('backend liveness and AI health propagation', async t => {
  let upstreamStatus = 200
  const upstream = createServer((_req, res) => {
    res.writeHead(upstreamStatus)
    res.end(JSON.stringify({ status: 'ok' }))
  })
  async function start(server) {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => new Promise(resolve => server.close(resolve)))
    return 'http://127.0.0.1:' + server.address().port
  }
  const ai = await start(upstream)
  const base = await start(createServer(createApp(ai)))
  assert.deepEqual(await (await fetch(base + '/api/health')).json(), { service: 'backend', status: 'ok' })
  assert.equal((await fetch(base + '/api/health/ai')).status, 200)
  upstreamStatus = 500
  assert.equal((await fetch(base + '/api/health/ai')).status, 503)
})
