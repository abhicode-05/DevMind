# Contributing to DevMind

Start with the [offline setup](README.md#offline-quick-start) and [architecture guide](AGENTS.md). Use a disposable development database and the mock provider for tests. The demo account is shared and tests create and delete records.

## Make a change

1. Fork the repository and create a focused branch from `main`. Describe the problem and the expected behavior in your pull request.
2. Use Node 24 and run `npm ci` and `npm run db:generate -w backend` at the repository root. Keep a single root lockfile. Pin direct Python dependencies.
3. Add a regression test for each fix. Include a migration for schema changes and document changes to configuration or API behavior.
4. Keep authentication, repository ownership checks and service tokens on the server. Treat imported source as data and never run it. Use synthetic repositories and remove private data from screenshots.

## Check the change

With the seeded demo running in Docker and Chrome installed, run the following from the repository root. Rebuild the stack after editing containerized services.

```sh
npm run lint
npm test
npm run test:ui
npm run build
docker compose exec -T ai-engine ruff check app tests --target-version py313 --no-cache
docker compose exec -T ai-engine python -m pytest -q -p no:cacheprovider
docker compose exec -T backend npm run test:integration -w backend
npm run test:api
npm run test:regression
npm run test:e2e
```

Review `git diff --cached` and run `git diff --cached --check` before committing. Include test results, any skipped checks and relevant screenshots in the pull request. Use the [security policy](SECURITY.md) for sensitive reports.
