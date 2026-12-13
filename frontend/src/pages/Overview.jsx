import React from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  ArrowUpRight,
  FolderGit2,
  GitCompareArrows,
  GitFork,
  MessagesSquare,
  GitBranch,
  Terminal,
} from 'lucide-react'
import { useApp } from '../state'
import { RepoCard, Loading } from '../components/ui'
import Topology from '../components/Topology'
import { startDemo } from '../services/demo'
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
            Follow a function from its definition to the files that call it.
            Ask questions, inspect the source and compare commits in one workspace.
          </p>
          <div className="actions">
            {user ? <>
              <Link className="button primary" to="/dashboard">Open dashboard <ArrowRight size={16} /></Link>
              <Link className="button" to="/import"><GitBranch size={16} /> Import repository</Link>
            </> : <>
              <button className="button primary" onClick={startDemo}>Explore live demo <ArrowRight size={16} /></button>
              <a className="button" href="https://github.com/abhicode-05/DevMind" target="_blank" rel="noopener noreferrer">
                <GitBranch size={16} /> View on GitHub
              </a>
            </>}
          </div>
          {!user && <small className="demo-caption">Sample repository · Mock AI · No account or API key required</small>}
        </div>
        <Topology />
      </section>
      {!user && <section className="demo-tour" aria-label="Explore Number Lab">
        {[
          [MessagesSquare, 'chat', 'Ask about a function', 'Jump from a cited answer to the exact lines.'],
          [GitFork, 'dependencies', 'Trace an import', 'Follow the link between two Python modules.'],
          [GitCompareArrows, 'compare', 'Review a bug fix', 'See how changing one operator affects the result.'],
        ].map(([Icon, section, title, detail]) => (
          <button key={section} onClick={() => startDemo(section)}>
            <Icon size={18} className="accent" />
            <span><strong>{title}</strong><small>{detail}</small></span>
            <ArrowUpRight size={15} />
          </button>
        ))}
      </section>}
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
