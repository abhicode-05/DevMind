import React, { createContext, useContext, useEffect, useState } from 'react'
import { CheckCircle2, X } from 'lucide-react'
import { api } from './services/api'
const Context = createContext()
export const useApp = () => useContext(Context)
export function Provider({ children }) {
  const [session, setSession] = useState({
    user: null,
    providers: {},
    restoring: true,
    authError: '',
  })
  const [version, retryAuth] = useState(0)
  useEffect(() => {
    let active = true,
      generation = 0
    const check = async () => {
      const request = ++generation
      try {
        const data = await api.me()
        if (active && request === generation)
          setSession({ ...data, restoring: false, authError: '' })
      } catch {
        if (active && request === generation)
          setSession({
            user: null,
            providers: {},
            restoring: false,
            authError: 'Unable to restore your session.',
          })
      }
    }
    const restored = event => {
      // A cached document retains its original API adapter across sign-out.
      if (event.persisted) window.location.reload()
      else check()
    }
    const expired = () => {
      generation++
      setSession((s) => ({ ...s, user: null }))
      check()
    }
    check()
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', restored)
    window.addEventListener('devmind:unauthorized', expired)
    return () => {
      active = false
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', restored)
      window.removeEventListener('devmind:unauthorized', expired)
    }
  }, [version])
  return (
    <WorkspaceProvider
      key={session.user?.id || 'guest'}
      session={session}
      refresh={() => retryAuth((n) => n + 1)}
    >
      {children}
    </WorkspaceProvider>
  )
}
function WorkspaceProvider({ children, session, refresh }) {
  const { user } = session
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('devmind.theme') === 'light' ? 'light' : 'dark' }
    catch { return 'dark' }
  })
  const [repos, setRepos] = useState(null),
    [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0)
  const [toast, notify] = useState('')
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('devmind.theme', theme) } catch { /* Use the in-memory theme. */ }
  }, [theme])
  useEffect(() => {
    if (!user) return
    let active = true
    setError('')
    api
      .repositories()
      .then((list) => {
        if (active) setRepos(list)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [attempt, user?.id])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => notify(''), 4000)
    return () => clearTimeout(timer)
  }, [toast])
  const add = async (value) => {
    const repo = await api.importRepository(value)
    setRepos((list) => [...(list || []), repo])
    return repo
  }
  return (
    <Context.Provider
      value={{
        theme,
        setTheme,
        ...session,
        refresh,
        repos,
        error,
        retry: () => setAttempt((n) => n + 1),
        notify,
        add,
      }}
    >
      {children}
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={18} />
          {toast}
          <button aria-label="Dismiss notification" onClick={() => notify('')}>
            <X size={15} />
          </button>
        </div>
      )}
    </Context.Provider>
  )
}
