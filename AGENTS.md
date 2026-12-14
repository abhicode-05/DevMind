# DevMind contributor guide

## Architecture decisions

- Keep the React/Vite client in `frontend/src`, the Express API in `backend/src`, and the FastAPI package in `ai-engine/app`. The root npm workspace owns the JavaScript lockfile. Python uses an isolated virtual environment.
- Use same-origin `/api` requests from the browser. Vite handles the development proxy and Nginx handles the built client. Backend-to-AI requests use `AI_ENGINE_URL` and a finite timeout.
- PostgreSQL owns application records, Redis owns transient cache and queue state, and Chroma owns vectors. Keep these services private to the Compose network. Define volumes in Compose.
- Keep liveness endpoints cheap. Keep Prisma schema and committed SQL migrations in `backend/prisma`. Resolve the API user from its Redis-backed session. The development demo uses the seeded workspace account. Scope every nested resource to its parent and workspace.

## Coding conventions

- The backend owns BullMQ processing with concurrency two. Compose sets `EMBEDDED_WORKER=false` and runs the backend worker in its own container. Standalone Express embeds it by default. Keep job creation and repository creation atomic. The dispatcher republishes pending SQL records by UUID. Preserve the active-job uniqueness constraint and check cancellation before committing source updates.
- Fetch an owner-scoped SQL revision before cache lookup. The operations migration increments revisions on repository and file writes. Recreate both backend and AI containers after model changes. Cache keys include a digest of model settings and inputs.
- GitHub imports accept public HTTPS repository URLs and use fixed GitHub API routes. Reject redirects, invalid paths and oversized content. Keep credentials, query strings, prompts and source out of logs.
- Render generated Markdown through the sanitizer. Keep the executable test schema strict for Gemini. Offline review plans may omit code when the source contract is unknown.

- Use JavaScript ES modules, React function components and Tailwind utilities. Put API construction in `app.js` and process startup in `server.js` so tests can bind ephemeral ports.
- Use snake_case and type hints in Python. Keep HTTP handlers small and return JSON health responses with stable service and status fields.
- Read configuration at service boundaries. Commit example values in `.env.example` and keep credentials out of client variables, logs and version control.
- Update the root lockfile when changing npm dependencies. Pin direct Python dependencies in `ai-engine/requirements.txt`.

## Development and checks

Render builds the last stage of each Dockerfile. Keep it production-only and preserve the explicit development targets for Compose. The Render API is the only service with a migration hook. Private service discovery uses `AI_ENGINE_HOSTPORT` instead of `AI_ENGINE_URL`. Never pass both or send AI credentials on a redirect. Keep the [Render rehearsal](docs/render.md) local and separate from actual provisioning.

Use `compose.yaml` with `.env.development.example` for local development. The standalone `compose.cloud.yaml` uses managed data services. See [the deployment guide](docs/cloud.md). Keep direct Neon credentials confined to the migration service, use the native Redis TLS endpoint for both clients, and keep Chroma and Gemini keys in FastAPI. Run live probes only against authorized test resources. They write temporary data and can incur usage charges. Never run development seeding, integration tests or browser tests against production.

Run commands from the repository root. Follow README.md for first-time environment setup, platform-specific Python commands and the direct data-service probes.

| Command | Purpose |
| --- | --- |
| `npm ci` | Install workspace dependencies |
| `npm run lint` | Check application and end-to-end JavaScript |
| `npm run test:ui` | Vitest and React Testing Library |
| `npm run test:api` | Jest and Supertest against the demo-enabled stack |
| `docker compose exec -T ai-engine python -m pytest -q -p no:cacheprovider` | Python contract tests and integration with Chroma |
| `npm run test:regression` | Existing frontend checks in sequence |
| `npm run test:e2e` | Playwright full offline workflow. Set CAPTURE_DOCS=1 to regenerate README screenshots |
| `npm run build:vercel -w frontend` | Build the browser demo when DEVMIND_BACKEND_ORIGIN is unset. Use SHOWCASE_PREVIEW=1 and SHOWCASE_ONLY=1 with the Playwright command to test it separately. |
| `npm run test:e2e -- e2e/github-public.spec.mjs` | Optional real GitHub import on a local, disposable mock stack with TEST_PUBLIC_GITHUB=1. Requires network access. |
| `npm run dev:frontend` / `npm run dev:backend` | Start the corresponding development server |
| `ai-engine/.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir ai-engine --reload` | Start FastAPI locally on Windows |
| `docker compose exec backend npm run test:integration -w backend` | Verify database-backed CRUD, foreign keys, scoping and cascades |
| `docker compose exec -T ai-engine python -m unittest discover -s tests -v` | Verify chunking, evidence, incremental indexing and owner isolation against Chroma |
| `npm test` | Exercise Express liveness and AI success/failure propagation |
| `npm exec --yes --package=oxlint@1.97.0 -- oxlint backend frontend --deny-warnings` | Lint JavaScript and JSX |
| `ai-engine/.venv/Scripts/ruff.exe check ai-engine/app ai-engine/tests --target-version py313` | Lint Python after installing Ruff 0.17.7 in the virtual environment |
| `node --test frontend/tests/workspace.test.mjs frontend/tests/dependency-layout.test.mjs` | Verify section loading, source metadata, filtering and layout |
| `node --test frontend/tests/chat-browser.test.mjs` | Verify authenticated streaming, regeneration, clipboard, Monaco citations, stop and history in Chrome |
| `npm run build` | Compile the production frontend |
| `npm run test:jobs -w frontend` | Exercise duplicate submission, cancellation and completed BullMQ indexing against the demo stack |
| `npm run test:history:browser -w frontend` | Check commit comparison and Monaco against mocked history in Chrome |
| `npm run test:graph -w frontend` | Check Dagre layout, grouping, filters and progressive node limits |
| `npm run test:graph:browser -w frontend` | Check the graph-to-source workflow in installed Chrome against the demo-enabled stack |
| `npm run test:tools -w frontend` | Verify the five tool pages, PostgreSQL history, clipboard and Markdown downloads in headless Chrome against the development stack (mock provider and demo login enabled) |
| `docker compose config --quiet` | Validate the interpolated stack with a populated .env |
| `docker compose up --build --wait` | Build and start the stack |
| `docker compose down` | Stop the stack and retain data volumes |

After changing service names, ports, proxies or container paths, start the stack and run the README smoke checks. Verify both the frontend-proxied AI route and the direct FastAPI route.
