import { withIndex } from './rag.js'
import { cached } from './cache.js'
import { HttpError } from '../middleware/http.js'
import { database, workspaceEmail } from '../config/database.js'

export async function workspaceUser(db = database()) {
  return db.user.upsert({
    where: { email: workspaceEmail },
    update: {},
    create: { email: workspaceEmail, displayName: 'Local workspace' },
  })
}

export const resources = {
  repositories: { model: 'repository', parent: 'userId' },
  files: { model: 'repositoryFile', parent: 'repositoryId' },
  conversations: { model: 'conversation', parent: 'repositoryId' },
  messages: { model: 'message', parent: 'conversationId' },
  reports: { model: 'analysisReport', parent: 'repositoryId' },
  documents: { model: 'generatedDocument', parent: 'repositoryId' },
}

export class WorkspaceService {
  constructor(db, userId) {
    this.db = db
    this.userId = userId
  }

  async repository(id) {
    const where = { id, userId: this.userId }
    const scope = await this.db.repository.findUniqueOrThrow({
      where,
      select: { id: true, userId: true, syncedCommit: true, revision: true },
    })
    return cached(
      scope,
      'metadata',
      null,
      () => this.db.repository.findUniqueOrThrow({ where }),
      300,
    )
  }
  async writeFile(params, operation, data) {
    const { repositoryId, id } = params
    return this.db.$transaction(async (tx) => {
      const owned =
        await tx.$queryRaw`SELECT id FROM "Repository" WHERE id=${repositoryId}::uuid AND "userId"=${this.userId}::uuid FOR UPDATE`
      if (!owned.length) throw new HttpError(404, 'Repository was not found.')
      const where = { id, repositoryId }
      if (operation === 'delete') return tx.repositoryFile.delete({ where })
      const row =
        operation === 'create'
          ? await tx.repositoryFile.create({ data: { ...data, repositoryId } })
          : await tx.repositoryFile.update({ where, data })
      const [size] =
        await tx.$queryRaw`SELECT count(*) AS files, sum(octet_length(content)) AS bytes FROM "RepositoryFile" WHERE "repositoryId"=${repositoryId}::uuid`
      if (size.files > 1000 || size.bytes > 8000000)
        throw new HttpError(
          413,
          'Repository limit is 1,000 files and 8 MB of source.',
        )
      return row
    })
  }
  async conversation(id) {
    return this.db.conversation.findFirstOrThrow({
      where: { id, repository: { userId: this.userId } },
    })
  }
  async collection(type, params) {
    const { model, parent } = resources[type]
    let parentId = this.userId
    if (parent === 'repositoryId')
      parentId = (await this.repository(params.repositoryId)).id
    if (parent === 'conversationId')
      parentId = (await this.conversation(params.conversationId)).id
    return { table: this.db[model], scope: { [parent]: parentId } }
  }

  async list(type, params, { offset, limit, metadata }) {
    const { table, scope } = await this.collection(type, params)
    const orderBy =
      type === 'messages'
        ? { sequence: 'asc' }
        : [{ createdAt: 'asc' }, { id: 'asc' }]
    const select =
      metadata && type === 'files'
        ? { id: true, path: true, language: true, commitSha: true }
        : undefined
    return table.findMany({
      where: scope,
      orderBy,
      skip: offset,
      take: limit,
      select,
    })
  }
  async get(type, params) {
    if (type === 'repositories') return this.repository(params.id)
    const { table, scope } = await this.collection(type, params)
    return table.findUniqueOrThrow({ where: { id: params.id, ...scope } })
  }
  async create(type, params, data) {
    if (type === 'files') return this.writeFile(params, 'create', data)
    const { table, scope } = await this.collection(type, params)
    if (type === 'repositories')
      return table.create({
        data: {
          ...data,
          ...scope,
          conversations: { create: { title: 'Workspace chat' } },
        },
      })
    return table.create({ data: { ...data, ...scope } })
  }
  async update(type, params, data) {
    const { table, scope } = await this.collection(type, params)
    if (
      type === 'files' &&
      (data.content !== undefined || data.path !== undefined) &&
      data.commitSha === undefined
    )
      data = { ...data, commitSha: null }
    if (type === 'files') return this.writeFile(params, 'update', data)
    if (type === 'repositories' && (data.name || data.owner)) {
      const current = await this.repository(params.id)
      if (
        (data.name && data.name !== current.name) ||
        (data.owner && data.owner !== current.owner)
      )
        data = { ...data, syncedCommit: null }
    }
    return table.update({ where: { id: params.id, ...scope }, data })
  }
  async remove(type, params) {
    if (type === 'files') return this.writeFile(params, 'delete')
    if (type === 'repositories')
      return withIndex(this.db, this.userId, params.id, 'delete')
    const { table, scope } = await this.collection(type, params)
    await table.delete({ where: { id: params.id, ...scope } })
  }

  async addTurn(conversationId, { content, path }) {
    const chat = await this.conversation(conversationId)
    const file =
      path &&
      (await this.db.repositoryFile.findUnique({
        where: { repositoryId_path: { repositoryId: chat.repositoryId, path } },
      }))
    if (path && !file)
      throw new HttpError(404, 'Selected file no longer exists.')
    const result = await withIndex(
      this.db,
      this.userId,
      chat.repositoryId,
      'answer',
      { question: content, path },
    )
    const citations = result.citations.map(
      (c, i) =>
        `[${i + 1}] ${c.path}:${c.start_line}-${c.end_line} (${c.commit_sha})`,
    )
    const reply = [
      result.provider === 'mock' ? 'Offline provider' : '',
      result.answer,
      ...citations,
    ]
      .filter(Boolean)
      .join('\n')
    return this.db.$transaction([
      this.db.message.create({
        data: { conversationId, role: 'USER', content },
      }),
      this.db.message.create({
        data: { conversationId, role: 'ASSISTANT', content: reply },
      }),
    ])
  }
}
