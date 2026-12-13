import React, { useEffect, useRef, useState } from 'react'
import { api } from '../services/api'
import { useApp } from '../state'

export default function JobStatus({ repo, reload, empty }) {
  const [job, setJob] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const { retry } = useApp()
  const last = useRef(null)
  const running = ['QUEUED', 'RUNNING'].includes(job?.status)
  useEffect(() => {
    const controller = new AbortController()
    let timer
    async function check() {
      try {
        const [row] = await api.latestJob(repo.key, controller.signal)
        if (controller.signal.aborted) return
        setJob(row)
        if (
          row?.status === 'COMPLETED' &&
          last.current !== row.id &&
          (last.current || (empty && row.kind === 'import'))
        ) {
          reload()
          retry()
        }
        last.current =
          row?.status === 'COMPLETED' ? row.id : row ? 'pending' : null
        if (['QUEUED', 'RUNNING'].includes(row?.status))
          timer = setTimeout(check, 2000)
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message)
      }
    }
    check()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [repo.key, refresh])
  async function act() {
    setBusy(true)
    setError('')
    try {
      if (running) await api.cancelJob(repo.key, job.id)
      else {
        last.current = 'pending'
        setJob(await api.startJob(repo.key, empty ? 'import' : 'index'))
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
      setRefresh((n) => n + 1)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3 mb-4" aria-live="polite">
      {job && (
        <small>
          {job.kind === 'import' ? 'Import' : 'Index'} ·{' '}
          {job.status.toLowerCase()} {job.error}
        </small>
      )}
      {running && (
        <progress aria-label="Job progress" value={job.progress} max={100} />
      )}
      <button className="button" disabled={busy} onClick={act}>
        {running ? 'Cancel job' : empty ? 'Import source' : 'Re-index source'}
      </button>
      {error && (
        <span role="alert">
          {error}{' '}
          <button
            onClick={() => {
              setError('')
              setRefresh((n) => n + 1)
            }}
          >
            Refresh status
          </button>
        </span>
      )}
    </div>
  )
}
