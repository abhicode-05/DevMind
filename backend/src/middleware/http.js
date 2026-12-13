import { randomUUID } from 'node:crypto'
import { ZodError } from 'zod'

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function requestLog(req, res, next) {
  const start = performance.now()
  const requestId = randomUUID()
  res.set('X-Request-Id', requestId)
  res.on('finish', () =>
    console.log(
      JSON.stringify({
        requestId,
        method: req.method,
        route: req.route?.path || 'unmatched',
        status: res.statusCode,
        durationMs: Math.round(performance.now() - start),
      }),
    ),
  )
  next()
}

export function handleError(error, req, res, next) {
  if (res.headersSent) return next(error)
  let status = 500,
    message = 'Internal server error.'
  if (error instanceof ZodError) {
    status = 400
    message = error.issues
      .map((i) => [i.path.join('.'), i.message].filter(Boolean).join(': '))
      .join('; ')
  } else if (error instanceof HttpError) {
    status = error.status
    message = error.message
    if (error.retryAfter) res.set('Retry-After', String(error.retryAfter))
  } else if (error.type === 'entity.parse.failed') {
    status = 400
    message = 'Request body must be valid JSON.'
  } else if (error.type === 'entity.too.large') {
    status = 413
    message = 'Request body is too large.'
  } else if (['P1001','P1002','P2024','P2028'].includes(error.code)) {
    status = 503
    message = 'Database operation timed out. Please retry.'
  } else if (error.code === 'P2002') {
    status = 409
    message = 'A record with this identifier already exists.'
  } else if (error.code === 'P2034') {
    status = 409
    message = 'Repository changed concurrently. Refresh and retry.'
  } else if (['P2025', 'P2003'].includes(error.code)) {
    status = 404
    message = 'Record or parent was not found.'
  }
  if (status === 500)
    console.error(
      JSON.stringify({
        event: 'request_error',
        requestId: res.get('X-Request-Id'),
        type: 'internal',
      }),
    )
  res
    .status(status)
    .json({ error: { message, requestId: res.get('X-Request-Id') } })
}
