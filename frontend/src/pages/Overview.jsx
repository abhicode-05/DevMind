import React from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  ArrowUpRight,
  FolderGit2,
  GitBranch,
  Terminal,
} from 'lucide-react'
import { useApp } from '../state'
import { RepoCard, Loading } from '../components/ui'
import Topology from '../components/Topology'
export function RepoList({ children }) {
  const { repos, error, retry } = useApp()
  if (error)
    return (
      <div className="state" role="alert">
        {error}
        <button className="button" onClick={retry}>
          Retry
        </button>
      </div>
    )
  return repos ? children(repos) : <Loading />
}
export default function Overview() {
  const { user } = useApp()
  return (
    <div className="container landing">
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">
            <Terminal size={15} /> CODEBASE INTELLIGENCE
          </div>
          <h1>
            Understand your
            <br />
            <span>codebase.</span>
          </h1>
          <p>
            Explore source code, trace dependencies, and ask questions about
            your GitHub repositories in one workspace.
          </p>
          <div className="actions">
            <Link className="button primary" to="/dashboard">
              Open dashboard
              <ArrowRight size={16} />
            </Link>
            <Link className="button" to="/import">
              <GitBranch size={16} />
              Import repository
            </Link>
          </div>
        </div>
        <Topology />
      </section>
      {user && (
        <section className="examples">
          <div className="section-heading">
            <div className="flex items-center gap-3">
              <FolderGit2 className="accent" size={21} />
              <h2>Repositories</h2>
            </div>
            <Link to="/dashboard">
              View all <ArrowUpRight size={15} />
            </Link>
          </div>
          <RepoList>
            {(repos) => (
              <div className="card-grid">
                {repos.slice(0, 3).map((r) => (
                  <RepoCard key={r.key} repo={r} />
                ))}
              </div>
            )}
          </RepoList>
        </section>
      )}
    </div>
  )
}
