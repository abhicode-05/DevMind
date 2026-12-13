import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import '@fontsource-variable/inter/wght.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import './styles.css'
import { Login, PrivateRoutes } from './components/Auth'
import Shell from './components/Shell'
import { ErrorBoundary } from './components/ui'
import { Provider } from './state'
import Overview from './pages/Overview'
import { Dashboard, FormPage, Guide, Settings } from './pages/Account'
import Repository, { NotFound } from './pages/Repository'

createRoot(document.getElementById('root')).render(
  <ErrorBoundary>
    <BrowserRouter>
      <Provider>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<Overview />} />
            <Route path="login" element={<Login />} />
            <Route path="documentation" element={<Guide />} />
            <Route element={<PrivateRoutes />}>
              <Route path="dashboard" element={<Dashboard />} />

              <Route path="import" element={<FormPage />} />
              <Route
                path="repos/:owner/:id/:section?"
                element={<Repository />}
              />

              <Route path="settings" element={<Settings />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Provider>
    </BrowserRouter>
  </ErrorBoundary>,
)
