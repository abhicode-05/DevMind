import React, { useState } from 'react'
import { Navigate, Outlet, useSearchParams } from 'react-router-dom'
import { GitBranch } from 'lucide-react'
import { useApp } from '../state'
import { Loading } from './ui'
import { api } from '../services/api'
import { startDemo, showcase } from '../services/demo'

export function PrivateRoutes() {
  const { user, restoring, authError, refresh } = useApp()
  if (restoring) return <Loading />
  if (authError)
    return (
      <div className="state" role="alert">
        {authError}
        <button className="button" onClick={refresh}>
          Retry
        </button>
      </div>
    )
  return user ? <Outlet /> : <Navigate replace to="/login" />
}

export function Login() {
  const { user, providers, restoring, authError, refresh } = useApp()
  const [search] = useSearchParams()
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  if (restoring) return <Loading />
  if (user) return <Navigate replace to="/dashboard" />
  async function demo() {
    setBusy(true)
    try {
      await api.demo()
      window.location.replace('/dashboard')
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return (
    <div className="form-wrap">
      <section className="panel form-panel">
        <GitBranch className="accent" />
        <h1>{showcase ? 'Explore DevMind' : 'Log in to DevMind'}</h1>
        <p>{showcase ? 'This preview uses sample files and mock AI. GitHub sign-in and live imports are offline.' : 'Sign in to open your repository workspace.'}</p>
        {providers.github ? (
          <a className="button primary mt-4" href="/api/auth/github">
            Continue with GitHub
          </a>
        ) : (
          !showcase && !authError && <p>GitHub sign-in has not been configured.</p>
        )}
        <button className="button mt-4" onClick={startDemo}>Explore live demo</button>
        {providers.demo && (
          <button className="button mt-4" onClick={demo} disabled={busy}>
            Open development demo
          </button>
        )}
        {search.has('oauth') && (
          <p role="alert">
            GitHub sign-in did not complete. You can try again.
          </p>
        )}
        {(error || authError) && <p role="alert">{error || authError}</p>}
        {authError && (
          <button className="button" onClick={refresh}>
            Retry
          </button>
        )}
      </section>
    </div>
  )
}
