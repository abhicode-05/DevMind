import React, { useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  ArrowUpRight,
  BookOpen,
  GitBranch,
  LayoutDashboard,
  Menu,
  Moon,
  Settings,
  Sun,
  X,
} from 'lucide-react'
import { useApp } from '../state'
import { Brand } from './ui'
import { demoActive, exitDemo, showcase, startDemo } from '../services/demo'
export default function Shell() {
  const { theme, setTheme, user } = useApp()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  React.useEffect(() => {
    setOpen(false)
    window.scrollTo(0, 0)
  }, [pathname])
  return (
    <>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header className="topbar">
        <div className="nav-inner">
          <Brand />
          <nav
            className={'toplinks ' + (open ? 'open' : '')}
            aria-label="Main navigation"
          >
            <NavLink to="/" end>
              Overview
            </NavLink>
            <NavLink to="/dashboard">
              <LayoutDashboard size={14} />
              Dashboard
            </NavLink>
            <NavLink to="/documentation">
              <BookOpen size={14} />
              Documentation
            </NavLink>
            <NavLink to="/settings">
              <Settings size={14} />
              Settings
            </NavLink>
          </nav>
          <div className="nav-actions">
            <button
              className="icon-btn"
              aria-label={
                'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' theme'
              }
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            >
              {theme === 'dark' ? <Sun /> : <Moon />}
            </button>
            {showcase && !demoActive ? <button className="login-link" onClick={startDemo}>Try demo <ArrowUpRight size={14}/></button> :
            <Link className="login-link" to={user ? '/settings' : '/login'}>
              {user?.avatarUrl && (
                <img
                  src={user.avatarUrl}
                  alt=""
                  className="h-6 w-6 rounded-full"
                />
              )}
              {user?.username || user?.displayName || 'Log in'}
              <ArrowUpRight size={14} />
            </Link>}
            <button
              className="icon-btn mobile-menu"
              aria-expanded={open}
              aria-label="Toggle navigation"
              onClick={() => setOpen(!open)}
            >
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      {demoActive && <div className="demo-bar">
        <span>Demo mode · Sample code & mock AI · This tab only</span>
        <button onClick={exitDemo}>Exit demo</button>
      </div>}
      <main id="content">
        <Outlet />
      </main>
      <footer>
        <Brand />
        <span>
          <GitBranch size={13} /> Developer workspace
        </span>
      </footer>
    </>
  )
}
