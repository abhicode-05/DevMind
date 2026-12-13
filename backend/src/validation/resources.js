import { z } from 'zod'

export const identifier = z.string().uuid()
const text = (max) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !value.includes('\0'), 'Invalid text.')
const slug = text(100)
  .regex(/^[a-z\d_-][a-z\d._-]*$/i)
  .transform((v) => v.toLowerCase())
const content = z
  .string()
  .max(500000)
  .refine(
    (v) => Buffer.byteLength(v) <= 500000,
    'Files must be at most 500,000 bytes.',
  )
  .refine((v) => !v.includes('\0'), 'Invalid text.')
export const repository = z.strictObject({
  owner: slug,
  name: slug,
  description: text(2000).optional(),
  language: text(80).optional(),
})
export const file = z.strictObject({
  path: text(1024).refine(
    (v) =>
      !v.includes('\\') &&
      [...v].every((char) => char.codePointAt(0) >= 32) &&
      v.split('/').every((s) => s && s !== '.' && s !== '..'),
    'Use a relative file path.',
  ),
  content,
  commitSha: z
    .string()
    .regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i)
    .nullable()
    .optional(),
  language: text(80).nullable().optional(),
})
export const conversation = z.strictObject({ title: text(200) })
export const message = z.strictObject({
  role: z.enum(['USER', 'ASSISTANT']),
  content: text(30000),
})
export const report = z.strictObject({ title: text(200), summary: text(30000) })
export const question = z.strictObject({
  question: text(4096),
  path: file.shape.path.optional(),
  limit: z.number().int().min(1).max(12).optional(),
})
export const turn = z.strictObject({
  content: text(4096),
  path: file.shape.path.optional(),
})
export const patch = (schema) =>
  schema
    .partial()
    .refine((v) => Object.keys(v).length > 0, 'Supply at least one field.')

export function githubUrl(input) {
  const { url } = z
    .strictObject({
      url: z
        .string()
        .max(250)
        .regex(
          /^https:\/\/github\.com\/[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,104}\/?$/i,
          'Use a public HTTPS github.com/owner/repository URL.',
        ),
    })
    .parse(input)
  const [, , , owner, name] = url.split('/')
  return repository.parse({ owner, name: name.replace(/\.git$/i, '') })
}
