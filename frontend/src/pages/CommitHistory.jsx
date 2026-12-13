import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { api } from '../services/api'
import { patchHunks } from '../services/patchHunks'
import './history.css'

const PatchDiff = lazy(() =>
  import('../components/Editor').then((module) => ({
    default: module.PatchDiff,
  })),
)
const short = (sha) => sha.slice(0, 9)

function useGitPage(id, kind, query) {
  const [state, setState] = useState(null),
    [retry, setRetry] = useState(0)
  const key = JSON.stringify([id, kind, query, retry])
  useEffect(() => {
    const controller = new AbortController()
    api
      .gitPage(id, kind, query, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ key, data })
      })
      .catch((err) => {
        if (!controller.signal.aborted) setState({ key, error: err.message })
      })
    return () => controller.abort()
  }, [key])
  return {
    ...(state?.key === key ? state : {}),
    retry: () => setRetry((n) => n + 1),
  }
}
function LoadState({ page }) {
  return page.error ? (
    <p role="alert">
      {page.error} <button onClick={page.retry}>Retry</button>
    </p>
  ) : !page.data ? (
    <small role="status">Loading from GitHub…</small>
  ) : null
}
function Pager({ value, set, page, label }) {
  return (
    <div className="history-pager">
      <button disabled={value === 1} onClick={() => set(value - 1)}>
        Previous {label}
      </button>
      <span>Page {value}</span>
      <button disabled={!page.data?.more} onClick={() => set(value + 1)}>
        Next {label}
      </button>
    </div>
  )
}

function ChangedFile({ file }) {
  const [number, setNumber] = useState(0)
  const hunks = useMemo(() => patchHunks(file.patch), [file.patch])
  return (
    <section aria-label="Changed file">
      <h3>{file.path}</h3>
      <small>
        {file.status}
        {file.previous && ' from ' + file.previous} · +{file.additions} / −
        {file.deletions}
      </small>
      {file.incomplete && (
        <p>
          {file.patch
            ? 'Partial patch. Some changed lines may be missing.'
            : 'Patch unavailable. GitHub may omit binary, oversized or rename-only diffs.'}
        </p>
      )}
      {hunks.length > 0 ? (
        <>
          <label>
            Patch hunk
            <select
              value={number}
              onChange={(e) => setNumber(Number(e.target.value))}
            >
              {hunks.map((h, i) => (
                <option key={i} value={i}>
                  {h.label}
                </option>
              ))}
            </select>
          </label>
          <Suspense fallback={<p>Loading diff editor…</p>}>
            <PatchDiff path={file.path} hunk={hunks[number]} />
          </Suspense>
        </>
      ) : (
        file.patch && <pre>{file.patch}</pre>
      )}
    </section>
  )
}

function Comparison({ repo, base, target, onSync, synced }) {
  const page = useGitPage(repo.key, 'compare', { base, target })
  const [index, choose] = useState(0),
    [summary, setSummary] = useState(null)
  const [busy, setBusy] = useState(''),
    [notice, setNotice] = useState('')
  const diff = page.data
  async function act(action) {
    setBusy(action)
    setNotice('')
    try {
      const data = await api.gitAction(repo.key, action, { base, target })
      if (action === 'summary') setSummary(data)
      else {
        onSync(data.commit)
        setNotice('Changed files synchronized to ' + short(data.commit) + '.')
      }
    } catch (err) {
      setNotice(err.message)
    } finally {
      setBusy('')
    }
  }
  if (!diff) return <LoadState page={page} />
  return (
    <section className="history-result">
      <h3>
        {short(base)} → {short(target)}
      </h3>
      <p>
        {diff.status} · {diff.ahead} ahead · {diff.behind} behind ·{' '}
        {diff.files.length} listed files ·{' +'}
        {diff.files.reduce((n, f) => n + f.additions, 0)} / −
        {diff.files.reduce((n, f) => n + f.deletions, 0)}
      </p>
      {diff.mergeBase !== base && (
        <p>
          GitHub shows changes since the common ancestor {short(diff.mergeBase)}
          .
        </p>
      )}
      {diff.fileLimit && (
        <p role="status">
          GitHub’s 300-file comparison limit was reached. The file list and
          totals may be incomplete.
        </p>
      )}
      {diff.incomplete && <p role="status">Patch coverage is incomplete.</p>}
      {diff.files.length > 0 ? (
        <>
          <label>
            Changed file
            <select
              value={index}
              onChange={(e) => choose(Number(e.target.value))}
            >
              {diff.files.map((f, i) => (
                <option key={f.path} value={i}>
                  {f.status} · {f.path} (+{f.additions} / −{f.deletions})
                </option>
              ))}
            </select>
          </label>
          <ChangedFile key={diff.files[index].path} file={diff.files[index]} />
        </>
      ) : (
        <p>No changed files in this comparison.</p>
      )}
      <div className="history-pager">
        <button
          disabled={!!busy || !diff.files.some((f) => f.patch)}
          onClick={() => act('summary')}
        >
          Summarize changes
        </button>
        <button
          disabled={
            !!busy ||
            diff.status !== 'ahead' ||
            diff.fileLimit ||
            (synced && synced !== base)
          }
          onClick={() => act('reindex')}
        >
          Re-index changed files
        </button>
      </div>
      {diff.status !== 'ahead' ? (
        <small>Re-indexing requires a target that descends from the base commit.</small>
      ) : synced && synced !== base ? (
        <small>Choose {short(synced)} as the base for the next update.</small>
      ) : (
        <small>Re-indexing updates DevMind’s stored copies of changed files, including removals.</small>
      )}
      {busy && (
        <p role="status">
          {busy === 'summary'
            ? 'Reviewing patches…'
            : 'Updating the source index…'}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {summary && (
        <article>
          <h3>
            {summary.provider === 'mock'
              ? 'Mock AI · offline preview'
              : 'Gemini change review'}
          </h3>
          <small>
            {summary.includedFiles} files included ·{' '}
            {summary.partial
              ? 'Partial patch context'
              : 'Available patches fit the context'}
          </small>
          <p>{summary.summary}</p>
          <h4>Affected functionality</h4>
          <p>{summary.functionality}</p>
          <h4>Potential regression risks</h4>
          <p>{summary.risks}</p>
        </article>
      )}
    </section>
  )
}

export default function CommitHistory({ repo }) {
  const [branch, setBranch] = useState(''),
    [bp, setBp] = useState(1),
    [cp, setCp] = useState(1)
  const [base, setBase] = useState(repo.demoBase || ''),
    [target, setTarget] = useState(repo.demoBase ? repo.syncedCommit : ''),
    [pair, setPair] = useState(null)
  const [synced, setSynced] = useState(repo.syncedCommit || '')
  const branches = useGitPage(repo.key, 'branches', { page: bp })
  const commits = useGitPage(repo.key, 'commits', {
    page: cp,
    ...(branch ? { branch } : {}),
  })
  const rows = commits.data?.items || []
  const choices = [
    ...new Set(
      [base, target, synced, ...rows.map((c) => c.sha)].filter(Boolean),
    ),
  ]
  return (
    <section className="panel pad history">
      <h2>Commit history</h2>
      <label>
        Branch
        <select
          value={branch}
          onChange={(e) => {
            setBranch(e.target.value)
            setCp(1)
          }}
        >
          <option value="">Default branch</option>
          {[
            ...new Set(
              [
                branch,
                ...(branches.data?.items || []).map((b) => b.name),
              ].filter(Boolean),
            ),
          ].map((b) => (
            <option key={b}>{b}</option>
          ))}
        </select>
      </label>
      <LoadState page={branches} />
      <Pager label="branches" value={bp} set={setBp} page={branches} />
      <LoadState page={commits} />
      <div className="commit-list">
      {rows.map((c) => (
        <details key={c.sha}>
          <summary>
            <code>{short(c.sha)}</code> {c.message.split('\n')[0]}
          </summary>
          <p>
            {c.author} · {c.date && new Date(c.date).toLocaleString()} ·
            Committed by {c.committer}
          </p>
          <pre>{c.message}</pre>
          <code>{c.sha}</code>
          <p>Parents · {c.parents.map(short).join(', ') || 'Root commit'}</p>
        </details>
      ))}
      </div>
      {commits.data && !rows.length && <p>No commits on this page.</p>}
      <Pager label="commits" value={cp} set={setCp} page={commits} />
      <h2>Compare commits</h2>
      {synced && <p>Last synchronized commit · {synced}</p>}
      <div className="compare-controls">
        {[
          ['Base commit', base, setBase],
          ['Target commit', target, setTarget],
        ].map(([label, value, set]) => (
          <label key={label}>
            {label}
            <select
              value={value}
              onChange={(e) => {
                set(e.target.value)
                setPair(null)
              }}
            >
              <option value="">Choose commit</option>
              {choices.map((sha) => (
                <option key={sha} value={sha}>
                  {short(sha)}{' '}
                  {rows.find((c) => c.sha === sha)?.message.split('\n')[0]}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button
          disabled={!base || !target}
          onClick={() => setPair({ base, target })}
        >
          Compare
        </button>
      </div>
      {pair && (
        <Comparison
          key={pair.base + pair.target}
          repo={repo}
          {...pair}
          synced={synced}
          onSync={setSynced}
        />
      )}
    </section>
  )
}
