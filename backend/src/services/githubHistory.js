import { HttpError } from '../middleware/http.js'

const perPage = 30
const hash = /^[a-f0-9]{40}$/
export class GitHubHistory {
  constructor(repo, send = fetch, signal) {
    this.signal = signal
    this.root =
      'https://api.github.com/repos/' +
      [repo.owner, repo.name].map(encodeURIComponent).join('/')
    this.send = send
  }
  async get(path, params = {}) {
    const url = new URL(this.root + '/' + path)
    if (url.origin !== 'https://api.github.com' || !url.href.startsWith(this.root + '/'))
      throw new HttpError(400,'Invalid GitHub endpoint.')
    url.search = new URLSearchParams(params)
    let response
    try {
      response = await this.send(url, {
        redirect: 'error',
        signal: AbortSignal.any([AbortSignal.timeout(15000), ...(this.signal ? [this.signal] : [])]),
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'DevMind',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      })
    } catch {
      throw new HttpError(502, 'GitHub is unavailable. Please retry.')
    }
    if (!response.ok) {
      const message = (await response.json().catch(() => ({}))).message || ''
      if (
        response.status === 429 ||
        (response.status === 403 &&
          (response.headers.has('retry-after') ||
            response.headers.get('x-ratelimit-remaining') === '0' ||
            /rate limit/i.test(message)))
      ) {
        const seconds =
          Number(response.headers.get('retry-after')) ||
          Math.max(
            1,
            Number(response.headers.get('x-ratelimit-reset')) -
              Math.floor(Date.now() / 1000),
          )
        const retry =
          response.headers.has('retry-after') ||
          response.headers.has('x-ratelimit-reset')
            ? seconds
            : 60
        const error = new HttpError(
          429,
          'GitHub rate limit reached. Retry in ' + retry + ' seconds.',
        )
        error.retryAfter = retry
        throw error
      }
      if ([404, 422, 409].includes(response.status))
        throw new HttpError(
          response.status,
          response.status === 409
            ? 'GitHub has no comparable history for these revisions.'
            : 'GitHub could not find this public repository or revision.',
        )
      throw new HttpError(502, 'GitHub could not complete this request.')
    }
    try {
      return {
        data: await response.json(),
        more: /rel="next"/.test(response.headers.get('link') || ''),
      }
    } catch {
      throw new HttpError(502,'GitHub returned an incomplete response. Please retry.')
    }
  }
  async list(kind, page, branch) {
    const { data, more } = await this.get(kind, {
      page,
      per_page: perPage,
      ...(branch ? { sha: branch } : {}),
    })
    return {
      page,
      more,
      items: data.map((row) =>
        kind === 'branches'
          ? { name: row.name, sha: row.commit.sha }
          : {
              sha: row.sha,
              message: row.commit.message,
              author: row.commit.author?.name,
              date: row.commit.author?.date,
              committer: row.commit.committer?.name,
              parents: row.parents.map((p) => p.sha),
            },
      ),
    }
  }
  async compare(base, target) {
    const { data } = await this.get('compare/' + base + '...' + target, {
      page: 1,
      per_page: 1,
    })
    if (
      !Array.isArray(data.files) ||
      data.base_commit?.sha !== base ||
      !hash.test(data.merge_base_commit?.sha || '')
    )
      throw new HttpError(502, 'GitHub returned an incomplete comparison.')
    let remaining = 1000000
    const files = data.files.map((f) => {
      const raw = typeof f.patch === 'string' ? f.patch : ''
      const patch = raw.slice(0, Math.min(100000, remaining))
      remaining -= patch.length
      const lines = patch.split('\n')
      const incomplete =
        !patch ||
        raw !== patch ||
        lines.filter((l) => l.startsWith('+')).length !== f.additions ||
        lines.filter((l) => l.startsWith('-')).length !== f.deletions
      return {
        path: f.filename,
        previous: f.previous_filename || null,
        status: f.status,
        sha: f.sha,
        additions: f.additions,
        deletions: f.deletions,
        patch,
        incomplete,
      }
    })
    return {
      base,
      target,
      mergeBase: data.merge_base_commit.sha,
      status: data.status,
      ahead: data.ahead_by,
      behind: data.behind_by,
      files,
      fileLimit: files.length >= 300,
      incomplete: files.length >= 300 || files.some((f) => f.incomplete),
    }
  }
  async blob(sha) {
    if (!hash.test(sha))
      throw new HttpError(422, 'The changed file has no readable blob.')
    const { data } = await this.get('git/blobs/' + sha)
    if (
      data.sha !== sha ||
      data.encoding !== 'base64' ||
      data.size > 500000 ||
      typeof data.content !== 'string'
    )
      throw new HttpError(422, 'A changed file exceeds the text index limits.')
    const bytes = Buffer.from(data.content, 'base64')
    if (bytes.length !== data.size || bytes.includes(0))
      throw new HttpError(422, 'A changed file is binary or incomplete.')
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        bytes,
      )
    } catch {
      throw new HttpError(422, 'A changed file is not UTF-8 text.')
    }
  }
}
