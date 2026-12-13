import { demoActive, demoTurn } from './demo.js'

export async function streamTurn(repo, chat, body, signal, onEvent) {
  if (demoActive) return demoTurn(repo, chat, body, signal, onEvent)
  const response = await fetch(
    '/api/repositories/' + repo + '/conversations/' + chat + '/stream',
    {
      method: 'POST',
      credentials: 'same-origin',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'X-DevMind-Request': '1',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(body),
    },
  )
  if (response.status === 401)
    window.dispatchEvent(new Event('devmind:unauthorized'))
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw Error(error.error?.message || 'The chat request failed.')
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = '',
    finished = false
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += value
      let boundary
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const lines = buffer.slice(0, boundary).split('\n')
        buffer = buffer.slice(boundary + 2)
        const event = lines.find((l) => l.startsWith('event: '))?.slice(7)
        if (!event) continue
        const data = JSON.parse(
          lines.find((l) => l.startsWith('data: ')).slice(6),
        )
        if (event === 'error') throw Error(data.message)
        if (event === 'done') finished = true
        onEvent(event, data)
      }
    }
    if (!finished)
      throw Error('The connection closed before the answer finished.')
  } finally {
    await reader.cancel().catch(() => {})
  }
}
