import { store, digest } from '../services/sessions.js'
import { HttpError } from './http.js'

export function rateLimit(name, defaultLimit, seconds = 60) {
  return async (req, res, next) => {
    const configured = Number(process.env[name])
    const limit =
      Number.isSafeInteger(configured) && configured > 0
        ? configured
        : defaultLimit
    const identity = req.user?.id || digest(req.ip || 'anonymous')
    const [count, ttl] = await (
      await store()
    ).eval(
      "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return {n,redis.call('TTL',KEYS[1])}",
      {
        keys: ['devmind:quota:' + name + ':' + identity],
        arguments: [String(seconds)],
      },
    )
    if (count > limit) {
      res.set('Retry-After', String(ttl))
      throw new HttpError(
        429,
        'Request limit reached. Retry in ' + ttl + ' seconds.',
      )
    }
    next()
  }
}
