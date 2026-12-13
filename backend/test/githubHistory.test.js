import test from 'node:test'
import assert from 'node:assert/strict'
import { GitHubHistory } from '../src/services/githubHistory.js'

test('retains available patches and marks mismatched counts, missing data, and clipped context', async () => {
  const base = 'a'.repeat(40),
    target = 'b'.repeat(40)
  const small = {
    filename: 'a',
    status: 'modified',
    additions: 1,
    deletions: 1,
    patch: '@@ -1 +1 @@\n-a\n+b',
  }
  const response = {
    base_commit: { sha: base },
    merge_base_commit: { sha: base },
    status: 'ahead',
    files: [
      small,
      { ...small, filename: 'b', additions: 4 },
      { ...small, filename: 'large', patch: small.patch + 'x'.repeat(120000) },
      { ...small, filename: 'binary', patch: undefined },
    ],
  }
  const gh = new GitHubHistory({ owner: 'test', name: 'repo' }, async () =>
    Response.json(response),
  )
  const result = await gh.compare(base, target)
  assert.deepEqual(
    result.files.map((f) => f.incomplete),
    [false, true, true, true],
  )
  assert.equal(result.files[0].patch, small.patch)
  assert.equal(result.files[2].patch.length, 100000)
  assert.equal(result.incomplete, true)
})
