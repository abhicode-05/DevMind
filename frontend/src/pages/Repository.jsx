import React, { lazy, Suspense, useState } from 'react'
import { Link, NavLink, useParams, useSearchParams } from 'react-router-dom'
import {
  Activity,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Code2,
  FileCode2,
  FileText,
  Folder,
  GitBranch,
  GitCompareArrows,
  GitFork,
  LockKeyhole,
  MessagesSquare,
  PanelLeft,
  PanelsTopLeft,
} from 'lucide-react'
import { api, repoPath } from '../services/api'
import { Empty, Loading, MockLabel } from '../components/ui'
import { RepoList } from './Overview'
import { toolNames } from '../services/report'
import JobStatus from '../components/JobStatus'
const CommitHistory = lazy(() => import('./CommitHistory'))
const Assistant = lazy(() => import('../components/Assistant'))
const DeveloperTool = lazy(() => import('./DeveloperTool'))
const Editor = lazy(() => import('../components/Editor'))
const DependencyGraph = lazy(() => import('./DependencyGraph'))
const tabs = [
  ['', 'Workspace', PanelsTopLeft],
  ['chat', 'AI chat', MessagesSquare],
  ['source', 'Source', Code2],
  ['docs', 'Documentation', BookOpen],
  ['analysis', 'Analysis', Activity],
  ['dependencies', 'Dependencies', GitFork],
  ['compare', 'Compare', GitCompareArrows],
]
export function NotFound() {
  return (
    <Empty title="Page not found">
      <Link className="button" to="/dashboard">
        Back to dashboard
      </Link>
    </Empty>
  )
}
export default function Repository() {
  const { owner, id, section = '' } = useParams()
  return (
    <Suspense fallback={<Loading />}>
      <RepoList>
        {(repos) => {
          const repo = repos.find((r) => r.id === id && r.owner === owner)
          return repo &&
            (tabs.some(([slug]) => slug === section) ||
              Object.hasOwn(toolNames, section)) ? (
            ['dependencies', 'compare'].includes(section) ? (
              <WorkspaceView
                key={repoPath(repo)}
                repo={repo}
                section={section}
                files={{}}
                reports={[]}
                documents={[]}
              />
            ) : (
              <Workspace
                key={repoPath(repo) + '/' + section}
                repo={repo}
                section={section}
              />
            )
          ) : (
            <NotFound />
          )
        }}
      </RepoList>
    </Suspense>
  )
}
function Workspace({ repo, section }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  React.useEffect(() => {
    const controller = new AbortController()
    setError('')
    api
      .workspace(repo.key, controller.signal, section)
      .then((result) => {
        if (!controller.signal.aborted) setData(result)
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message)
      })
    return () => controller.abort()
  }, [repo.key, attempt, section])
  if (error)
    return (
      <Empty title={error}>
        <button onClick={() => setAttempt((n) => n + 1)}>Retry</button>
      </Empty>
    )
  return data ? (
    <WorkspaceView
      repo={repo}
      section={section}
      {...data}
      reload={() => setAttempt((n) => n + 1)}
    />
  ) : (
    <Loading />
  )
}
function WorkspaceView({
  repo,
  section,
  files,
  reports,
  documents,
  reload,
  fileIds,
}) {
  const [collapsed, setCollapsed] = useState(false),
    [folder, setFolder] = useState(true)
  const [params, setParams] = useSearchParams()
  const paths = Object.keys(files),
    base = repoPath(repo)

  const path = Object.hasOwn(files, params.get('file'))
    ? params.get('file')
    : paths.find((p) => p.startsWith('src/index.')) || paths[0]
  const [source, setSource] = useState(null)
  const [attempt, retrySource] = useState(0)
  React.useEffect(() => {
    if (!fileIds || !path) return
    const controller = new AbortController()
    setSource(null)
    api
      .sourceFile(repo.key, fileIds[path], controller.signal)
      .then((row) => {
        if (!controller.signal.aborted) setSource(row)
      })
      .catch((err) => {
        if (!controller.signal.aborted) setSource({ path, error: err.message })
      })
    return () => controller.abort()
  }, [repo.key, fileIds, path, attempt])
  const fileButton = (p) => (
    <button
      className={'file ' + (path === p ? 'selected' : '')}
      key={p}
      onClick={() => setParams({ file: p })}
    >
      <FileCode2 size={14} />
      {p.startsWith('src/') ? p.slice(4) : p}
    </button>
  )
  return (
    <div className="container repo-page">
      <div className="breadcrumbs">
        <Link to="/dashboard">Repositories</Link>
        <ChevronRight size={13} />
        {repo.owner}
      </div>
      <div className="repo-title">
        <h1>{repo.id}</h1>
        {section !== 'compare' && repo.syncedCommit && (
          <span className="branch">
            <GitBranch size={13} /> {repo.syncedCommit.slice(0, 9)}
          </span>
        )}
        {repo.sample && <MockLabel />}
      </div>
      <nav className="tabs" aria-label="Repository navigation">
        {tabs.map(([slug, label, Icon]) => (
          <NavLink
            end
            key={slug}
            to={
              base +
              (slug ? '/' + slug : '') +
              (params.size ? '?' + params : '')
            }
          >
            <Icon size={15} />
            {label}
          </NavLink>
        ))}
      </nav>
      <nav className="tool-nav" aria-label="Developer tools">
        {Object.entries(toolNames).map(([slug, label]) => (
          <NavLink
            key={slug}
            to={base + '/' + slug + (params.size ? '?' + params : '')}
          >
            {label}
          </NavLink>
        ))}
      </nav>
      {Object.hasOwn(toolNames, section) && (
        <DeveloperTool
          key={section}
          tool={section}
          repo={repo}
          files={files}
          initialPath={path}
          initialStart={params.get('start')}
          initialEnd={params.get('end')}
        />
      )}
      {!section && (
        <JobStatus repo={repo} reload={reload} empty={!paths.length} />
      )}
      {(section === '' || section === 'source') && (
        <div
          className={
            'work-grid ' +
            (section === 'source' ? 'focus ' : '') +
            (collapsed ? 'collapsed' : '')
          }
        >
          <aside className="panel tree">
            <button
              className="pane-title"
              aria-label="Toggle file explorer"
              aria-expanded={!collapsed}
              onClick={() => setCollapsed(!collapsed)}
            >
              <PanelLeft size={16} />
              {!collapsed && 'Explorer'}
            </button>
            {!collapsed && (
              <div className="tree-items">
                <button
                  className="file"
                  aria-expanded={folder}
                  onClick={() => setFolder(!folder)}
                >
                  {folder ? (
                    <ChevronDown size={13} />
                  ) : (
                    <ChevronRight size={13} />
                  )}
                  <Folder size={15} />
                  src
                </button>
                {folder && (
                  <div className="nested">
                    {paths.filter((p) => p.startsWith('src/')).map(fileButton)}
                  </div>
                )}
                {paths.filter((p) => !p.startsWith('src/')).map(fileButton)}
              </div>
            )}
          </aside>
          <section className="panel source">
            <div className="pane-title">
              <FileCode2 size={15} />
              {path}
              <LockKeyhole className="ml-auto" size={13} />
              <small>Read only</small>
            </div>
            <Suspense fallback={<Loading />}>
              {path && fileIds && source?.path !== path ? (
                <Loading />
              ) : path && fileIds && source.error ? (
                <Empty title={source.error}>
                  <button onClick={() => retrySource((n) => n + 1)}>
                    Retry
                  </button>
                </Empty>
              ) : path ? (
                <Editor
                  path={path}
                  value={fileIds ? source.content : files[path]}
                  start={Number(params.get('start'))}
                  end={Number(params.get('end'))}
                />
              ) : (
                <Empty title="No source files yet" />
              )}
            </Suspense>
          </section>
          {!section && <Assistant repo={repo} path={path} files={files} />}
        </div>
      )}
      {section === 'chat' && (
        <div className="standalone-chat">
          <Assistant repo={repo} path={path} files={files} />
        </div>
      )}
      {section === 'docs' &&
        (documents.length ? (
          documents.map((doc) => (
            <article key={doc.id} className="panel pad guide">
              <FileText className="accent" />
              <h2>{doc.title}</h2>
              <p>{doc.content}</p>
              <Link className="button" to={base + '/source'}>
                Read source
              </Link>
            </article>
          ))
        ) : (
          <Empty title="No generated documents yet" />
        ))}
      {section === 'analysis' && (
        <section className="panel pad">
          <h2>Code analysis</h2>
          {reports.length ? (
            reports.map((r) => (
              <article key={r.id}>
                <h3>{r.title}</h3>
                <p>{r.summary}</p>
              </article>
            ))
          ) : (
            <p>No saved analysis reports yet.</p>
          )}
          <div className="metrics">
            {[
              ['Files', paths.length],
              [
                'Source modules',
                paths.filter((p) => p.startsWith('src/')).length,
              ],
              [
                'Non-empty lines',
                Object.values(files)
                  .join('\n')
                  .split('\n')
                  .filter((s) => s.trim()).length,
              ],
            ].map(([k, v]) => (
              <div key={k}>
                <strong>{v}</strong>
                <small>{k}</small>
              </div>
            ))}
          </div>
          <h3>File breakdown</h3>
          {paths.map((p) => (
            <Link
              className="setting-row"
              key={p}
              to={base + '/source?file=' + encodeURIComponent(p)}
            >
              <span>{p}</span>
              <small>{files[p].trimEnd().split('\n').length} lines</small>
            </Link>
          ))}
        </section>
      )}
      {section === 'dependencies' && (
        <Suspense fallback={<Loading />}>
          <DependencyGraph repo={repo} />
        </Suspense>
      )}
      {section === 'compare' && <CommitHistory repo={repo} />}
    </div>
  )
}
