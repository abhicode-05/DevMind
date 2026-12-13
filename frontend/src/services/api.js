import { demoApi, demoActive, showcase } from './demo.js'

async function request(path, options = {}) {
  const response = await fetch('/api' + path, {
    ...options,
    signal: AbortSignal.any([
      AbortSignal.timeout(options.method === 'POST' ? 195000 : 65000),
      ...(options.signal ? [options.signal] : []),
    ]),
    credentials: 'same-origin',
    headers: {
      'X-DevMind-Request': '1',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  const body =
    response.status === 204
      ? null
      : await response.json().catch(() => {
          throw Error(
            'The service returned an invalid response. Retry shortly.',
          )
        })
  if (response.status === 401)
    window.dispatchEvent(new Event('devmind:unauthorized'))
  if (!response.ok) throw Error(body?.error?.message || 'Request failed.')
  return body
}

async function list(path, signal, params = '') {
  const rows = []
  for (;;) {
    const page = await request(
      path + '?limit=100&offset=' + rows.length + params,
      {
        signal,
      },
    )
    rows.push(...page)
    if (page.length < 100) return rows
  }
}

const post = (path, body) =>
  request(path, { method: 'POST', body: JSON.stringify(body) })
const view = (row) => ({
  ...row,
  key: row.id,
  id: row.name,
  color: { Python: 'amber', JavaScript: 'violet' }[row.language] || 'green',
})
export const repoPath = (repo) =>
  '/repos/' + encodeURIComponent(repo.owner) + '/' + encodeURIComponent(repo.id)
const liveApi = {
  latestJob: (key, signal) =>
    request('/repositories/' + key + '/jobs?limit=1', { signal }),
  startJob: (key, kind) => post('/repositories/' + key + '/jobs', { kind }),
  cancelJob: (key, id) =>
    request('/repositories/' + key + '/jobs/' + id, { method: 'DELETE' }),
  gitPage: (id, kind, params, signal) =>
    request(
      '/repositories/' +
        id +
        '/git/' +
        kind +
        '?' +
        new URLSearchParams(params),
      { signal },
    ),
  gitAction: (id, kind, pair) =>
    post('/repositories/' + id + '/git/' + kind, pair),
  sourceFile: (key, id, signal) =>
    request('/repositories/' + key + '/files/' + id, { signal }),
  dependencies: (key, signal) =>
    request('/repositories/' + key + '/dependencies', { signal }),
  toolHistory: (key, tool, signal, offset = 0) =>
    request(
      '/repositories/' + key + '/tools/' + tool + '?limit=21&offset=' + offset,
      { signal },
    ),
  generateReport: (key, tool, options) =>
    post('/repositories/' + key + '/tools/' + tool, options),
  async me() {
    if (showcase) return { user: null, providers: {} }
    const res = await fetch('/api/auth/me', {
      signal: AbortSignal.timeout(10000),
      credentials: 'same-origin',
      cache: 'no-store',
    })
    if (!res.ok && res.status !== 401) throw Error('Session check failed.')
    return res.json()
  },
  demo: () => post('/auth/demo', {}),
  logout: () => post('/auth/logout', {}),
  async repositories() {
    return (await list('/repositories')).map(view)
  },
  async importRepository(value) {
    if (value === null) return view(await post('/import', { sample: true }))
    const parts = value
      .trim()
      .match(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)\/?$/i)
    if (!parts)
      throw Error('Enter a GitHub repository URL with an owner and name.')
    return view(await post('/import', { url: value.trim() }))
  },
  async workspace(key, signal, section) {
    const path = '/repositories/' + key
    const [rows, reports, documents] = await Promise.all([
      section === 'docs'
        ? []
        : list(
            path + '/files',
            signal,
            section === 'source' ? '&metadata=true' : '',
          ),
      section === 'analysis' ? list(path + '/reports', signal) : [],
      section === 'docs' ? list(path + '/documents', signal) : [],
    ])
    return {
      files: Object.fromEntries(rows.map((row) => [row.path, row.content])),
      fileIds:
        section === 'source'
          ? Object.fromEntries(rows.map((row) => [row.path, row.id]))
          : null,
      reports,
      documents,
    }
  },
  conversations: (key, signal) =>
    list('/repositories/' + key + '/conversations', signal),
  createChat: (key) =>
    post('/repositories/' + key + '/conversations', {
      title: 'Workspace chat',
    }),
  messages: (id, signal) => list('/conversations/' + id + '/messages', signal),
  send: (id, content, path) =>
    post('/conversations/' + id + '/turns', { content, path }),
  async health(endpoint, signal) {
    return (await request('/health' + endpoint, { signal })).status === 'ok'
  },
}

export const api = demoActive ? demoApi : liveApi
