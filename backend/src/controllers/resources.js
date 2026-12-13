import { z } from 'zod'
import { patch, turn } from '../validation/resources.js'

export const pagination = z.strictObject({
  offset: z.coerce.number().int().min(0).max(2147483647).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

export function controller(type, schema) {
  const query = type === 'files' ? pagination.extend({metadata:z.literal('true').optional()}) : pagination
  return {
    list: async (req, res) =>
      res.json(
        await req.workspace.list(type, req.params, query.parse(req.query)),
      ),
    get: async (req, res) =>
      res.json(await req.workspace.get(type, req.params)),
    create: async (req, res) =>
      res
        .status(201)
        .json(
          await req.workspace.create(type, req.params, schema.parse(req.body)),
        ),
    update: async (req, res) =>
      res.json(
        await req.workspace.update(
          type,
          req.params,
          patch(schema).parse(req.body),
        ),
      ),
    remove: async (req, res) => {
      await req.workspace.remove(type, req.params)
      res.sendStatus(204)
    },
  }
}
export async function addTurn(req, res) {
  res
    .status(201)
    .json(
      await req.workspace.addTurn(
        req.params.conversationId,
        turn.parse(req.body),
      ),
    )
}
