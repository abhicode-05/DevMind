import React from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight,
  Box,
  Braces,
  CircuitBoard,
  Command,
  LoaderCircle,
  SearchX,
} from 'lucide-react'
import { repoPath } from '../services/api'

export function Brand() {
  return (
    <Link to="/" className="brand">
      <span className="brandmark">
        <Command size={19} />
      </span>
      DevMind
    </Link>
  )
}
export function Loading() {
  return (
    <div role="status" className="state">
      <LoaderCircle className="spin" /> Loading workspace…
    </div>
  )
}
export function Empty({ title, children }) {
  return (
    <div className="state">
      <SearchX />
      <h3>{title}</h3>
      {children}
    </div>
  )
}
export function PageTitle({ title, detail, action }) {
  return (
    <div className="page-title">
      <div>
        <h1>{title}</h1>
        {detail && <p>{detail}</p>}
      </div>
      {action}
    </div>
  )
}
export function MockLabel() {
  return (
    <span className="mock">
      <i />
      Mock data
    </span>
  )
}
export function RepoCard({ repo }) {
  const Icon =
    { green: Box, violet: Braces, amber: CircuitBoard }[repo.color] || Box
  return (
    <Link className={'repo-card ' + repo.color} to={repoPath(repo)}>
      <div className="flex items-center justify-between">
        <span className="repo-icon">
          <Icon size={21} />
        </span>
        <ArrowUpRight size={16} />
      </div>
      <small>{repo.owner} /</small>
      <h3>{repo.id}</h3>
      <p>{repo.description}</p>
      <div className="language">
        <i />
        {repo.language}
        {repo.syncedCommit && <span>{repo.syncedCommit.slice(0,9)}</span>}
      </div>
    </Link>
  )
}
export class ErrorBoundary extends React.Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <main className="state">
        <h1>Unable to display this page</h1>
        <a href="/" className="button">
          Return home
        </a>
      </main>
    ) : (
      this.props.children
    )
  }
}
