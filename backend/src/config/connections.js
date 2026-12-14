export function integer(env, key, fallback, max) {
  const value = Number(env[key] ?? fallback)
  if (!Number.isInteger(value) || value < 1 || value > max)
    throw Error('Invalid ' + key)
  return value
}

function address(value, key) {
  try {
    const url = new URL(value)
    if (url.hostname && !url.hash) return url
  } catch { /* URL error objects can include the full input. */ }
  throw Error('Invalid ' + key)
}

export function managed(env) {
  if (env.DEPLOYMENT && !['local', 'managed'].includes(env.DEPLOYMENT))
    throw Error('Invalid DEPLOYMENT')
  return env.DEPLOYMENT === 'managed'
}

export function postgresUrl(env, direct = false) {
  const key = direct ? 'DIRECT_URL' : 'DATABASE_URL'
  const url = address(env[key], key)
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw Error('Invalid ' + key)
  if (managed(env) || url.hostname.endsWith('.neon.tech')) {
    if (!url.hostname.endsWith('.neon.tech') || !url.username || !url.password ||
        !/^\/[^/]+$/.test(url.pathname) ||
        url.hostname.split('.')[0].endsWith('-pooler') === direct)
      throw Error('Expected ' + (direct ? 'direct' : 'pooled') + ' Neon ' + key)
    for (const [name, val] of url.searchParams) {
      if (!['sslmode', 'sslaccept', 'channel_binding', 'schema', 'connect_timeout',
        'connection_limit', 'pool_timeout', 'socket_timeout'].includes(name) ||
        (name === 'sslmode' && val !== 'require') ||
        (name === 'sslaccept' && val !== 'strict')) throw Error('Invalid Neon TLS or query settings')
    }
    url.searchParams.set('sslmode', 'require')
    url.searchParams.set('sslaccept', 'strict')
    url.searchParams.set('connect_timeout', '10')
    url.searchParams.set('socket_timeout', direct ? '120' : '30')
    url.searchParams.set('pool_timeout', '10')
    url.searchParams.set('connection_limit', direct ? '1' : String(integer(env, 'DB_POOL_SIZE', 5, 50)))
  }
  return url.href
}

export function migrationUrl(env) {
  const direct = new URL(postgresUrl(env, true))
  if (managed(env)) {
    const pooled = new URL(postgresUrl(env))
    if (pooled.hostname.replace('-pooler.', '.') !== direct.hostname ||
        pooled.pathname !== direct.pathname ||
        pooled.searchParams.get('schema') !== direct.searchParams.get('schema'))
      throw Error('Neon runtime and migration targets must match')
  }
  return direct.href
}

export function redisOptions(env = process.env) {
  const cloud = managed(env)
  const url = address(env.REDIS_URL || (cloud ? '' : 'redis://localhost:6379'), 'REDIS_URL')
  const tls = url.protocol === 'rediss:'
  if (!['redis:', 'rediss:'].includes(url.protocol) || url.search ||
      !/^\/?\d*$/.test(url.pathname) ||
      ((cloud || url.hostname.endsWith('.upstash.io')) &&
       (!tls || !url.hostname.endsWith('.upstash.io') || !url.password ||
        !['', '/', '/0'].includes(url.pathname))))
    throw Error('Use a native Upstash rediss:// connection on database 0')
  const secure = { servername: url.hostname, rejectUnauthorized: true }
  const connectTimeout = 5000
  return {
    cache: {
      url: url.href, disableOfflineQueue: true,
      socket: { connectTimeout, ...(tls ? { tls: true, ...secure } : {}),
        reconnectStrategy: n => n < 3 ? 200 * 2 ** n : false },
    },
    queue: {
      host: url.hostname, port: Number(url.port || 6379),
      db: Number(url.pathname.slice(1) || 0),
      username: decodeURIComponent(url.username) || undefined,
      password: decodeURIComponent(url.password) || undefined,
      ...(tls ? { tls: secure } : {}), connectTimeout,
      retryStrategy: n => Math.min(n * 500, 10000),
    },
  }
}

export function aiOrigin(env = process.env) {
  // Render supplies a private, single-label DNS name and port via fromService.
  if (env.AI_ENGINE_HOSTPORT !== undefined) {
    const match = /^(devmind-ai(?:-[a-z0-9]+)*):([1-9]\d{0,4})$/.exec(env.AI_ENGINE_HOSTPORT)
    if (!match || Number(match[2]) > 65535 || env.AI_ENGINE_URL)
      throw Error('Invalid private AI_ENGINE_HOSTPORT or conflicting AI_ENGINE_URL')
    return 'http://' + match[0]
  }
  const url = address(env.AI_ENGINE_URL || (managed(env) ? '' :
    'http://127.0.0.1:' + (env.AI_PORT || 8000)), 'AI_ENGINE_URL')
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.pathname !== '/' ||
      (managed(env) && url.href !== 'http://ai-engine:8000/' && url.protocol !== 'https:'))
    throw Error('Invalid AI_ENGINE_URL')
  return url.origin
}

export function validateRuntime(env = process.env, worker = false) {
  redisOptions(env)
  aiOrigin(env)
  integer(env, 'JOB_TIMEOUT_MS', 300000, 300000)
  integer(env, 'AI_REQUEST_TIMEOUT_MS', 90000, 300000)
  integer(env, 'DB_POOL_SIZE', 10, 100)
  if (!managed(env)) return
  postgresUrl(env)
  for (const key of ['API_REQUESTS_PER_MINUTE', 'CHAT_REQUESTS_PER_MINUTE', 'AUTH_REQUESTS_PER_MINUTE',
    'GRAPH_REQUESTS_PER_MINUTE', 'AI_REQUESTS_PER_DAY', 'CHAT_CONTEXT_TOKENS']) {
    if (env[key] !== undefined) integer(env, key, 1, 1000000)
  }
  if (env.NODE_ENV !== 'production' || env.ENABLE_DEMO_LOGIN === 'true' ||
      env.AI_PROVIDER !== 'gemini' || (env.AI_SERVICE_TOKEN?.length || 0) < 32)
    throw Error('Managed mode requires production, demo disabled, Gemini and AI_SERVICE_TOKEN')
  if (!worker && (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET))
    throw Error('Missing GitHub OAuth configuration')
}

export async function deadline(promise, ms = 4000) {
  let timer
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Connection timed out')), ms)
    })])
  } finally { clearTimeout(timer) }
}
