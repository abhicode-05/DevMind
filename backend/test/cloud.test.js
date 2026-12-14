import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { aiOrigin, migrationUrl, postgresUrl, redisOptions, validateRuntime, deadline } from '../src/config/connections.js'

const token = randomUUID()
const env = {
  DEPLOYMENT: 'managed', NODE_ENV: 'production', AI_PROVIDER: 'gemini',
  DATABASE_URL: 'postgresql://role:' + token + '@ep-example-pooler.region.aws.neon.tech/app?sslmode=require',
  DIRECT_URL: 'postgresql://role:' + token + '@ep-example.region.aws.neon.tech/app',
  REDIS_URL: 'rediss://default:' + token + '@sample.upstash.io:6379',
  AI_ENGINE_URL: 'http://ai-engine:8000', AI_SERVICE_TOKEN: token,
}

test('Neon pool limits, verified TLS and migration target consistency', () => {
  const url = new URL(postgresUrl(env))
  assert.equal(url.searchParams.get('sslmode'), 'require')
  assert.equal(url.searchParams.get('sslaccept'), 'strict')
  assert.equal(url.searchParams.get('connection_limit'), '5')
  assert.equal(new URL(migrationUrl(env)).searchParams.get('connection_limit'), '1')
  for (const changes of [
    {DIRECT_URL: env.DATABASE_URL}, {DIRECT_URL: env.DIRECT_URL + '2'},
    {DATABASE_URL: env.DIRECT_URL}, {DB_POOL_SIZE: 0},
    {DATABASE_URL: env.DATABASE_URL + '&sslaccept=accept_invalid_certs'},
    {DATABASE_URL: env.DATABASE_URL + '&sslmode=disable'},
  ]) assert.throws(() => migrationUrl({...env, ...changes}))
})

test('Upstash requires Redis TLS on both cache and queue connections', () => {
  const {cache, queue} = redisOptions(env)
  assert.equal(cache.socket.tls, true)
  assert.equal(cache.socket.rejectUnauthorized, true)
  assert.equal(queue.tls.servername, 'sample.upstash.io')
  assert.equal(queue.tls.rejectUnauthorized, true)
  assert.equal(queue.password, token)
  assert.equal(redisOptions({}).queue.host, 'localhost')
  for (const REDIS_URL of ['', env.REDIS_URL.replace('rediss:', 'redis:'), 'https://sample.upstash.io',
    env.REDIS_URL + '/1', env.REDIS_URL + '?tls=false']) {
    assert.throws(() => redisOptions({...env, REDIS_URL}))
  }
})

test('production fails closed with missing credentials and finite timeouts', async () => {
  validateRuntime(env, true)
  assert.throws(() => validateRuntime(env), /GitHub/)
  assert.throws(() => validateRuntime({...env, ENABLE_DEMO_LOGIN:'true'}, true))
  assert.throws(() => validateRuntime({...env, AI_SERVICE_TOKEN:''}, true))
  assert.throws(() => validateRuntime({...env, AI_REQUEST_TIMEOUT_MS:'NaN'}, true))
  await assert.rejects(deadline(new Promise(() => {}), 10), /timed out/)
})

test('Render private service discovery only accepts the configured internal DNS family', () => {
  const render = {...env, AI_ENGINE_URL: undefined, AI_ENGINE_HOSTPORT:'devmind-ai-1234:8000'}
  validateRuntime(render, true)
  assert.equal(aiOrigin(render), 'http://devmind-ai-1234:8000')
  for (const host of ['devmind-ai:65536', 'devmind-ai.example:8000', 'devmind-ai:80@other:80',
    'devmind-ai:0', 'devmind-ai:8000/path', '127.0.0.1:8000', '']) {
    assert.throws(() => aiOrigin({...render, AI_ENGINE_HOSTPORT:host}))
  }
  assert.throws(() => aiOrigin({...render, AI_ENGINE_URL:'https://example.invalid'}))
  assert.equal(aiOrigin(env), 'http://ai-engine:8000')
})
