import { digest, store } from './sessions.js'

export function cacheKey(repo, operation, input) {
  const settings = [
    'AI_PROVIDER',
    'GEMINI_MODEL',
    'GEMINI_EMBEDDING_MODEL',
    'AI_INPUT_TOKENS',
    'AI_OUTPUT_TOKENS',
    'AI_TOOL_OUTPUT_TOKENS',
    'AI_MIN_SCORE',
    'AI_CHUNK_BYTES',
    'AI_ENGINE_URL',
    'AI_ENGINE_HOSTPORT',
  ]
  const model = digest(
    JSON.stringify(settings.map((name) => process.env[name])),
  )
  return [
    'devmind',
    'cache',
    'v1',
    repo.userId,
    repo.id,
    repo.syncedCommit || 'local',
    repo.revision,
    model,
    operation,
    digest(JSON.stringify(input ?? null)),
  ].join(':')
}

// Always obtain the scoped revision from PostgreSQL before consulting Redis.
// A write makes older keys unreachable even if a slow request populates one later.
export async function cached(repo, operation, input, load, ttl = 180) {
  const key = cacheKey(repo, operation, input)
  let redis
  try {
    redis = await store()
    const value = await redis.get(key)
    if (value !== null) return JSON.parse(value)
  } catch {
    console.warn(JSON.stringify({ event: 'cache_read_failed', operation }))
  }
  const result = await load()
  if (redis && result != null) {
    const value = JSON.stringify(result)
    if (Buffer.byteLength(value) <= (operation === 'github-blob' ? 1000000 : 262144)) {
      try {
        await redis.set(key, value, { EX: ttl })
      } catch {
        console.warn(JSON.stringify({ event: 'cache_write_failed', operation }))
      }
    }
  }
  return result
}
