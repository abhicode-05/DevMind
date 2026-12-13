import React, { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  BookOpen,
  Download,
  FolderPlus,
  Search,
  Sun,
  Moon,
  MonitorCheck,
} from 'lucide-react'
import { useApp } from '../state'
import { RepoCard, Empty, PageTitle } from '../components/ui'
import { RepoList } from './Overview'
import { api, repoPath } from '../services/api'
import { demoActive } from '../services/demo'
export function Dashboard() {
  const [query, setQuery] = useState('')
  const { user } = useApp()
  return (
    <div className="container page">
      <PageTitle
        title="Dashboard"
        detail={
          user
            ? 'Workspace for ' + user.displayName
            : 'Your repository workspace'
        }
        action={
          <Link className="button primary" to="/import">
            <FolderPlus size={16} />
            Import repository
          </Link>
        }
      />
      <div className="section-heading">
        <div className="flex items-center gap-3">
          <h2>Repositories</h2>
        </div>
        <label className="search">
          <Search size={16} />
          <input
            aria-label="Search repositories"
            placeholder="Search repositories"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <RepoList>
        {(repos) => {
          const list = repos.filter((r) =>
            (r.owner + '/' + r.id).includes(query.trim().toLowerCase()),
          )
          return list.length ? (
            <div className="card-grid">
              {list.map((r) => (
                <RepoCard key={repoPath(r)} repo={r} />
              ))}
            </div>
          ) : (
            <Empty title="No matching repositories">
              <button className="button" onClick={() => setQuery('')}>
                Clear search
              </button>
            </Empty>
          )
        }}
      </RepoList>
    </div>
  )
}
export function FormPage() {
  const { add, notify, providers, user } = useApp()
  const navigate = useNavigate()
  const [value, setValue] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  async function submit(e, offline = false) {
    e.preventDefault()
    if (demoActive) offline = true
    setError('')
    setBusy(true)
    try {
      const repo = await add(offline ? null : value)
      notify(demoActive ? 'Sample loaded in this tab' : offline ? 'Sample import queued' : 'GitHub import queued')
      navigate(repoPath(repo))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="form-wrap">
      <form onSubmit={submit} className="panel form-panel">
        <div className="flex items-center justify-between">
          <div className="repo-icon">
            <Download />
          </div>
        </div>
        <h1>Import repository</h1>
        {demoActive ? <p>Load a second copy of Number Lab to try the import flow. Demo indexing is simulated in your browser. Live GitHub imports require a connected account.</p> : <>
        <p>Import text files from the default branch of a public GitHub repository.</p>
        <label>
          GitHub repository URL
          <input
            required
            maxLength={250}
            type="url"
            placeholder="https://github.com/owner/repo"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        </>}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {!demoActive && <button className="button primary" disabled={busy}>
          {busy ? 'Importing…' : 'Import repository'}
          <ArrowRight size={16} />
        </button>}
        {providers.offline && !user.githubId && (
          <button className="button" type="button" disabled={busy} onClick={e=>submit(e,true)}>
            Import offline sample
          </button>
        )}
      </form>
    </div>
  )
}
function Health({ name, path }) {
  const [status, setStatus] = useState('Checking')
  useEffect(() => {
    const controller = new AbortController()
    api
      .health(path, controller.signal)
      .then((ok) => setStatus(ok ? 'Online' : 'Unavailable'))
      .catch(() => {
        if (!controller.signal.aborted) setStatus('Unavailable')
      })
    return () => controller.abort()
  }, [path])
  return (
    <div className="setting-row">
      <span>{name}</span>
      <strong aria-live="polite">{status}</strong>
    </div>
  )
}
export function Settings() {
  const { theme, setTheme, user, notify } = useApp()
  return (
    <div className="container page narrow">
      <PageTitle title="Settings" detail="Manage your workspace preferences." />
      <section className="panel pad">
        <h2>Appearance</h2>
        <div className="setting-row">
          <span>Color theme</span>
          <div className="segments">
            {['dark', 'light'].map((t) => (
              <button
                key={t}
                aria-pressed={theme === t}
                onClick={() => setTheme(t)}
              >
                {t === 'dark' ? <Moon size={15} /> : <Sun size={15} />} {t}
              </button>
            ))}
          </div>
        </div>
      </section>
      <section className="panel pad">
        <h2>Account</h2>
        <div className="setting-row">
          {user.avatarUrl && (
            <img
              src={user.avatarUrl}
              alt=""
              className="h-12 w-12 rounded-full"
            />
          )}
          <div>
            <strong>{user.displayName}</strong>
            <p>{user.username ? '@' + user.username : 'Development demo'}</p>
            <p>{user.bio}</p>
            {user.profileUrl && <a href={user.profileUrl}>GitHub profile</a>}
          </div>
          <button
            className="button"
            onClick={async () => {
              try {
                await api.logout()
                window.location.replace('/login')
              } catch (err) {
                notify(err.message)
              }
            }}
          >
            Sign out
          </button>
        </div>
      </section>
      {!demoActive && <section className="panel pad">
        <h2>
          <MonitorCheck size={19} />
          Live service status
        </h2>
        <Health name="Backend" path="" />
        <Health name="AI engine" path="/ai" />
      </section>}
    </div>
  )
}
export function Guide() {
  return (
    <div className="container page narrow">
      <PageTitle
        title="Documentation"
        detail="Getting started with the DevMind workspace."
      />
      <section className="panel pad guide">
        <BookOpen className="accent" />
        <h2>Explore a repository</h2>
        <p>
          {demoActive ? 'Your sample files, mock reports and conversations stay in this browser tab. Exit demo to clear them. You can try 30 mock questions, reports or summaries per demo session.' :
            'Choose Explore live demo on the homepage to try Number Lab. Connected workspaces support GitHub imports and save repository data, reports and conversations in PostgreSQL.'}
        </p>
        <h3>Read the source</h3>
        <p>
          Open the workspace and select a file from the explorer. The center
          panel provides a read-only Monaco editor. Use Source for a wider,
          focused view.
        </p>
        <h3>Trace a change</h3>
        <p>
          Open Dependencies to follow a module import, or Compare to view line
          changes between two sample commits. The AI chat can explain a selected
          file or describe dependencies.
        </p>
        <Link className="button primary" to="/dashboard">
          Browse repositories
          <ArrowRight size={16} />
        </Link>
      </section>
    </div>
  )
}
