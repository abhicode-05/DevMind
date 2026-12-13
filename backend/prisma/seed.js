import { database } from '../src/config/database.js'
import { workspaceUser } from '../src/services/workspace.js'

const entry = (id, owner, description, language, color) => ({
  id,
  owner,
  description,
  language,
  color,
})
const seeds = [
  entry(
    'orbit-api',
    'devmind-labs',
    'Event-driven API and request routing.',
    'TypeScript',
    'green',
  ),
  entry(
    'lattice-ui',
    'devmind-labs',
    'Accessible components for the web.',
    'JavaScript',
    'violet',
  ),
  entry(
    'vector-lab',
    'devmind-labs',
    'Vector search and ranking experiments.',
    'Python',
    'amber',
  ),
]
function filesFor(repo) {
  const py = repo.language === 'Python'
  const ext = py ? 'py' : repo.language === 'TypeScript' ? 'ts' : 'js'
  const main = 'src/index.' + ext
  const handler = 'src/handler.' + ext
  return {
    [main]: py
      ? 'from .handler import describe\n\n\ndef main():\n    return describe()\n'
      : '// Application entry point\nimport { describe } from "./handler"\n\nfunction main() {\n  return describe()\n}\n',
    [handler]: py
      ? 'def describe():\n    return {"name": "' + repo.id + '"}\n'
      : 'function describe() {\n  return { name: "' + repo.id + '" }\n}\n',
    'README.md':
      '# ' +
      repo.id +
      '\n\n' +
      repo.description +
      '\n\n## Development\n\nThe sample entry point delegates to the handler.\n',
    'config.json': JSON.stringify(
      { name: repo.id, branch: 'main', demo: true },
      null,
      2,
    ),
  }
}

const db = database()
try {
  const user = await workspaceUser(db)
  for (const fixture of seeds) {
    const { id: name, owner, description, language } = fixture
    const files = Object.entries(filesFor(fixture)).map(([path, content]) => ({
      path,
      content,
    }))
    await db.repository.upsert({
      where: { userId_owner_name: { userId: user.id, owner, name } },
      update: {},
      create: {
        userId: user.id,
        owner,
        name,
        description,
        language,
        sample: true,
        files: { create: files },
        jobs: { create: { status: 'COMPLETED', finishedAt: new Date() } },
        conversations: { create: { title: 'Workspace chat' } },
        reports: {
          create: {
            title: 'Seed source inventory',
            summary:
              'The sample includes two source modules, a README and a configuration file.',
          },
        },
        documents: {
          create: {
            title: name + ' documentation',
            content:
              description +
              ' The sample entry point delegates to the handler, which returns the repository name.',
          },
        },
      },
    })
  }
  console.log(
    JSON.stringify({
      event: 'development_seed_complete',
      repositories: seeds.length,
    }),
  )
} finally {
  await db.$disconnect()
}
