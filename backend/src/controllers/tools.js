import { z } from 'zod'
import { limitChat } from './chat.js'
import { callAi, withIndex } from '../services/rag.js'
import { HttpError } from '../middleware/http.js'
import { pagination } from './resources.js'

const range = z.object({
  path: z.string().min(1).max(1024),
  start: z.number().int().positive(),
  end: z.number().int().positive(),
}).strict().refine(({start, end}) => end >= start, 'Invalid source range')
const selected = z.object({ selection: range }).strict()
const tools = {
  documentation: z.object({ selection: range.optional(), document: z.enum(['README', 'Architecture', 'Installation', 'API', 'Function']) }).strict(),
  bugs: selected,
  complexity: selected,
  tests: selected,
  explanation: selected.extend({ level: z.enum(['beginner', 'intermediate', 'advanced']) }),
}
const titles = { bugs: 'Bug review', complexity: 'Complexity estimate', tests: 'Unit tests', explanation: 'Code explanation' }

export function registerTools(router) {
  for (const [tool, schema] of Object.entries(tools)) {
    const path = '/repositories/:repositoryId/tools/' + tool
    router.get(path, async (req, res) => {
      const repo = await req.workspace.repository(req.params.repositoryId)
      const { offset, limit } = pagination.parse(req.query)
      res.json(await req.workspace.db.toolReport.findMany({
        where: { repositoryId: repo.id, tool }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: offset, take: limit,
      }))
    })
    router.post(path, limitChat, async (req, res) => {
      const { selection, ...options } = schema.parse(req.body)
      if (options.document === 'Function' && !selection) throw new HttpError(422, 'Select a function.')
      const repo = await req.workspace.repository(req.params.repositoryId)
      const saved = await withIndex(req.workspace.db, req.user.id, repo.id, async (tx, files) => {
        const spec = { repository: repo.owner + '/' + repo.name, ...options }
        if (!selection && tool === 'documentation') {
          const priority = path => /(^|\/)(readme|package\.json|pyproject\.toml|requirements\.txt|dockerfile)/i.test(path) ? 0 : 1
          spec.overview = files.filter(file => file.content.trim()).sort((a, b) =>
            priority(a.path) - priority(b.path) || a.path.localeCompare(b.path)
          ).slice(0, 5).map(file => {
            const text = file.content.trimEnd().slice(0, 1000).split(/\r?\n/).slice(0, 16).join('\n')
            return { path: file.path, start: 1, end: text.split('\n').length, text }
          }).filter(sample => sample.text.trim())
        }
        if (selection) {
          const file = files.find(f => f.path === selection.path)
          if (!file) throw new HttpError(404, 'Source file was not found.')
          const lines = file.content.split(/\r?\n/)
          if (selection.end > lines.length) throw new HttpError(422, 'Selection extends beyond the file.')
          const text = lines.slice(selection.start - 1, selection.end).join('\n')
          if (!text.trim() || text.length > 12000) throw new HttpError(422, 'Select a non-empty range under 12,001 characters.')
          spec.selection = { ...selection, text }
        }
        const payload = await callAi(req.user.id, repo.id, 'tools/' + tool, spec)
        const title = [options.document || titles[tool], options.level, selection && selection.path + ':' + selection.start + '–' + selection.end].filter(Boolean).join(' · ')
        return tx.toolReport.create({ data: { repositoryId: repo.id, tool, title, payload } })
      })
      res.status(201).json(saved)
    })
  }
}
