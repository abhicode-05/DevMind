import { z } from 'zod'
import { HttpError } from '../middleware/http.js'
import { rateLimit } from '../middleware/limits.js'
import { withIndex, callAi } from '../services/rag.js'
import { turn, identifier } from '../validation/resources.js'

export const limitChat = [rateLimit('CHAT_REQUESTS_PER_MINUTE',20),rateLimit('AI_REQUESTS_PER_DAY',500,86400)]

const input = z.union([turn, z.strictObject({ regenerate: identifier })])

function historyContext(rows) {
  let remaining = Math.min(
    16384,
    Number(process.env.CHAT_CONTEXT_TOKENS || 2048),
  )
  const context = []
  for (const row of rows.slice(0, 24)) {
    const text = row.role + ': ' + row.content
    const cost = Buffer.byteLength(JSON.stringify(text)) + 1
    if (cost > remaining) break
    remaining -= cost
    context.unshift(text)
  }
  return context
}

async function* records(body) {
  let buffer = ''
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    let split
    while ((split = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, split)
      buffer = buffer.slice(split + 1)
      if (line) yield JSON.parse(line)
    }
    if (buffer.length > 131072) throw new Error('Invalid AI stream')
  }
  if (buffer.trim()) throw new Error('Incomplete AI stream')
}

export async function streamChat(req, res) {
  const { db, userId } = req.workspace
  const { repositoryId, conversationId } = req.params
  const body = input.parse(req.body)
  const chat = await db.conversation.findFirstOrThrow({
    where: { id: conversationId, repositoryId, repository: { userId } },
  })
  if (res.destroyed) return
  const controller = new AbortController()
  res.on('close', () => controller.abort())
  const { signal } = controller
  const rows = await db.message.findMany({
    where: { conversationId },
    orderBy: { sequence: 'desc' },
    take: 26,
  })
  const head = rows[0]?.id
  const regenerate = body.regenerate
  if (
    regenerate &&
    (regenerate !== head ||
      rows[0].role !== 'ASSISTANT' ||
      rows[1]?.role !== 'USER')
  )
    throw new HttpError(
      409,
      'Only the latest completed reply can be regenerated.',
    )
  const question = regenerate ? rows[1].content : body.content
  const path = regenerate ? rows[1].sourcePath : body.path
  const history = historyContext(regenerate ? rows.slice(2) : rows)
  const emit = (event, data) => {
    if (!res.destroyed)
      res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n')
  }
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no',
  })
  res.flushHeaders()
  const heartbeat = setInterval(() => {
    if (!res.destroyed) res.write(': heartbeat\n\n')
  }, 15000)
  try {
    emit('status', { text: 'Checking repository index…' })
    await withIndex(db, userId, repositoryId, 'index', undefined, signal)
    const upstream = await callAi(
      userId,
      repositoryId,
      'chat',
      { question, path: path || undefined, history },
      signal,
    )
    let content = '',
      complete = false
    const citations = []
    for await (const frame of records(upstream)) {
      signal.throwIfAborted()
      if (frame.type === 'error') throw new Error('Provider failed')
      if (frame.type === 'complete') {
        complete = true
        continue
      }
      if (frame.type === 'status') {
        emit('status', { text: frame.text })
        continue
      }
      if (frame.type !== 'delta' || complete || typeof frame.text !== 'string')
        throw new Error('Invalid AI response')
      content += frame.text
      if (content.length > 65536) throw new Error('Answer too large')
      if (frame.citation) citations.push(frame.citation)
      emit('delta', { text: frame.text })
    }
    if (!complete || !content) throw new Error('Incomplete AI response')
    const saved = await db.$transaction(async (tx) => {
      const locked =
        await tx.$queryRaw`SELECT c.id FROM "Conversation" c JOIN "Repository" r ON r.id=c."repositoryId" WHERE c.id=${conversationId}::uuid AND r.id=${repositoryId}::uuid AND r."userId"=${userId}::uuid FOR UPDATE OF c`
      if (!locked.length)
        throw new HttpError(404, 'Conversation no longer exists.')
      const last = await tx.message.findFirst({
        where: { conversationId },
        orderBy: { sequence: 'desc' },
      })
      if (last?.id !== head || last?.updatedAt.getTime() !== rows[0]?.updatedAt.getTime())
        throw new HttpError(
          409,
          'Conversation changed. Reload its history and retry.',
        )
      signal.throwIfAborted()
      if (regenerate)
        return [
          await tx.message.update({
            where: { id: regenerate },
            data: { content, citations },
          }),
        ]
      const user = await tx.message.create({
        data: {
          conversationId,
          role: 'USER',
          content: question,
          sourcePath: path,
        },
      })
      const assistant = await tx.message.create({
        data: { conversationId, role: 'ASSISTANT', content, citations },
      })
      if (!head && chat.title === 'Workspace chat')
        await tx.conversation.update({
          where: { id: conversationId },
          data: { title: question.slice(0, 70) },
        })
      signal.throwIfAborted()
      return [user, assistant]
    })
    emit('done', {
      messages: saved.map((m) => ({ ...m, sequence: String(m.sequence) })),
    })
  } catch (err) {
    if (!signal.aborted)
      emit('error', {
        message:
          err instanceof HttpError
            ? err.message
            : 'The answer could not be completed. Please retry.',
      })
  } finally {
    clearInterval(heartbeat)
    controller.abort()
    if (!res.destroyed) res.end()
  }
}
