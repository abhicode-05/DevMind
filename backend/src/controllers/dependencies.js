import { Worker } from 'node:worker_threads'
import { HttpError } from '../middleware/http.js'

export async function dependencies(req, res) {
  const repo = await req.workspace.repository(req.params.repositoryId)
  const files = await req.workspace.db.repositoryFile.findMany({
    where: { repositoryId: repo.id, repository: { userId: req.user.id } },
    select: { id: true, path: true, content: true },
  })
  if (res.destroyed) return
  const worker = new Worker(new URL('../services/dependencies/worker.js', import.meta.url), { workerData: files })
  const stop = () => { void worker.terminate() }
  res.once('close', stop)
  const timeout = setTimeout(stop, 60000)
  try {
    const graph = await new Promise((resolve, reject) => {
      worker.once('message', resolve)
      worker.once('error', reject)
      worker.once('exit', () => reject(new HttpError(503, 'Dependency analysis stopped before completion.')))
    })
    if (!res.destroyed) res.json(graph)
  } finally {
    clearTimeout(timeout)
    res.off('close', stop)
    stop()
  }
}
