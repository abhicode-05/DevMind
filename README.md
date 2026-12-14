# DevMind

[Live demo](https://devmind-rho.vercel.app) · [API reference](#database-and-rest-api) · [Test results](#test-results) · [Known limitations](#known-limitations) · [Deployment](#deployment-and-configuration)

DevMind helps developers trace a codebase from an import to the functions it calls. Ask questions with line-level citations, inspect changes in Monaco and export developer reports.

**Try it in two minutes.** Open the [public workspace](https://devmind-rho.vercel.app), select **Explore live demo**, ask where `add` is defined and open its citation. Follow the dependency from `index.py` to `math_ops.py`, then compare the two revisions to see why the arithmetic changed.

| Environment | Data and authentication | AI and indexing |
| --- | --- | --- |
| Public Vercel demo | Bundled Number Lab example in one browser tab, no login | Simulated imports and mock responses. No provider requests |
| Local Docker Compose | PostgreSQL, Redis sessions and a development account | BullMQ and persistent Chroma with deterministic mock embeddings by default |
| Connected deployment | Requires a separately hosted API and configured GitHub OAuth | Requires a worker, vector storage and server-side model credentials |

[Local setup](#offline-quick-start) · [Screenshots](#screenshots) · [Architecture](#architecture-and-features) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE)

## Technology stack

| Layer | Technologies |
| --- | --- |
| Workspace | React, JavaScript, Vite, Tailwind CSS, Monaco, React Flow and Dagre |
| API and jobs | Node.js, Express, Prisma, BullMQ and Redis |
| Retrieval and generation | Python, FastAPI, LangChain text splitters, ChromaDB and Gemini or a deterministic mock |
| Persistence and delivery | PostgreSQL, Docker Compose, Nginx and GitHub Actions |

## Features

- Import and index public source, track background jobs and browse files without running repository code.
- Stream answers, follow citations to highlighted lines and revisit previous conversations.
- Generate documentation, explanations, complexity estimates, bug reports and unit tests. Review and export the results as Markdown.
- Explore directed dependencies and compare commits side by side with patch-based summaries.

These features describe the full application. The public demo illustrates the workflow with sample data. The local development login shares a seeded workspace, while the OAuth implementation scopes records to each signed-in user.

## Offline quick start

Install Docker with Linux containers, Compose 2.24.4 or newer and Node 24 for the setup command. The initial image build requires network access. For local checks use npm, Chrome and Python 3.13.

```sh
git clone https://github.com/abhicode-05/DevMind.git
cd DevMind
```

From a fresh checkout, create a local environment with independent random credentials. This command refuses to overwrite an existing file.

```shell
node -e "const fs=require('node:fs'),key=()=>require('node:crypto').randomBytes(32).toString('hex');fs.writeFileSync('.env',fs.readFileSync('.env.example','utf8').replace('POSTGRES_PASSWORD=', 'POSTGRES_PASSWORD='+key()).replace('AI_SERVICE_TOKEN=', 'AI_SERVICE_TOKEN='+key()),{flag:'wx'})"
docker compose up -d --build --wait
docker compose exec -T backend npm run db:seed -w backend
```

Open [DevMind](http://localhost:3000/login), choose **Open development demo**, then **Import repository → Import offline sample**. Number Lab includes two Python modules, a README and two bundled sample revisions. The worker runs the same indexing pipeline as a public import. Wait for **Import · completed** and open `src/math_ops.py`. Ask “Where is def add left right defined?” in **AI chat**. Generate a README and a bug report, then choose lines 1–2 of the math module for unit tests. Explore the dependency arrow and compare **Introduce arithmetic helpers** with **Correct the addition operator**.

The sample works offline after installation. Its revision history is simulated. Mock AI uses lexical retrieval, extracts matching source and labels its output. The demo account is shared. The sample button requires development mode, demo login, the demo account and the mock provider. Each import creates an independent copy.

## Architecture and features

```mermaid
flowchart LR
  Browser --> Demo[Vercel demo]
  Demo --> Tab[Bundled data and session storage]
  Browser --> Web[Connected React client]
  Web -->|Same-origin /api| API[Express]
  API --> SQL[(PostgreSQL)]
  API --> Redis[(Redis)]
  Worker[BullMQ worker] --> SQL
  Worker --> Redis
  Worker --> GitHub
  API --> GitHub
  API --> AI[FastAPI and LangChain]
  Worker --> AI
  AI --> Chroma[(ChromaDB)]
  AI --> Provider{Provider}
  Provider --> Mock[Offline mock]
  Provider --> Gemini
```

The API authorizes each repository operation. PostgreSQL persists source, jobs, reports and conversations. The dispatcher delivers pending jobs to Redis. The dedicated worker reads the default branch, checks file limits and synchronizes embeddings. The AI engine uses repository and owner filters to retrieve evidence. Monaco supports read-only browsing and diffs. React Flow and Dagre render static dependencies.

## Screenshots

The desktop and mobile landing pages below were captured from Vercel. The workspace screenshots show the local Number Lab workflow with mock AI.

| Desktop | Mobile |
| --- | --- |
| ![DevMind public landing page](docs/screenshots/landing.png) | <img alt="Mobile demo navigation" src="docs/screenshots/mobile.png" width="220"> |

![Offline chat with cited source](docs/screenshots/chat.png)
![Generated tests for the sample](docs/screenshots/tests.png)
![Directed dependencies and source details](docs/screenshots/graph.png)
![Monaco comparison of two sample revisions](docs/screenshots/comparison.png)

## Configure GitHub sign-in

1. In GitHub **Settings → Developer settings → OAuth Apps**, register a dedicated OAuth app for this environment. For local Compose, use `http://localhost:3000` as the homepage and `http://localhost:3000/api/auth/github/callback` as the authorization callback URL.
2. In the root `.env`, set `APP_ORIGIN=http://localhost:3000`, `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. Keep the secret in the backend environment. Use the same hostname and port when opening DevMind. Host-run backends also need `REDIS_URL` pointing to a reachable Redis instance.
3. Run `docker compose up --build --wait` and select **Continue with GitHub** on the login page. GitHub sign-in works independently of the development seed.
4. For production, use a separate OAuth app, an HTTPS origin with the matching callback path, `NODE_ENV=production`, and `ENABLE_DEMO_LOGIN=false`. Terminate TLS at the public ingress and omit query strings, cookies, and authorization headers from proxy logs.

DevMind requests an empty scope for read-only public data. It exchanges the authorization code on the server using PKCE, fetches the public profile, and discards the access token. Sign-ins match the immutable GitHub user ID, so a renamed account keeps its records. [GitHub OAuth web flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) · [GitHub OAuth scopes](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps)

| Endpoint | Behavior |
| --- | --- |
| GET /api/auth/github | Start GitHub sign-in |
| GET /api/auth/github/callback | Consume browser-bound, single-use state and exchange the code |
| GET /api/auth/me | Return the current profile and enabled login methods; guests receive 401 |
| POST /api/auth/logout | Revoke the current session and clear cookies |
| POST /api/auth/demo | Enter the shared seed workspace when development demo login is enabled |

OAuth state expires after ten minutes. Opaque session cookies expire after eight hours and rotate on login. Redis stores hashed session identifiers and enforces expiration. Cookies are host-only, HTTP-only and SameSite=Lax; HTTPS deployments also use Secure and the __Host- prefix. API writes require the session cookie and `X-DevMind-Request: 1`. Browser writes must come from the app origin or an explicitly trusted CORS origin. Demo login and logout use the same write header.

For local demos set both `NODE_ENV=development` and `ENABLE_DEMO_LOGIN=true`. Production disables this route even when the demo flag is set. The development account is shared by anyone with access to that local instance. GitHub users see only their own repositories and nested records.

## Run all seven services

To set credentials manually instead of generating them in the quick start, start the Linux container engine and copy the template once in a fresh checkout.

```powershell
Copy-Item .env.example .env
```

On macOS or Linux use `cp .env.example .env`. Set a strong `POSTGRES_PASSWORD` and an independent random `AI_SERVICE_TOKEN` (at least 32 random bytes) in `.env` before the first launch. An existing local `.env` can be reused. Then run:

```shell
docker compose up --build --wait
docker compose ps
```

Open [DevMind](http://localhost:3000). These URLs use the default host ports. Use `docker compose logs -f` for diagnostics and `docker compose down` to stop the stack. Named volumes retain PostgreSQL, Redis and Chroma data across shutdowns. PostgreSQL applies initialization credentials on the first boot of an empty volume.

| Service | Location | Responsibility |
| --- | --- | --- |
| frontend | localhost:3000 | Nginx serves the React build and forwards /api to Express |
| backend | localhost:4000 | Express API and AI-engine health proxy |
| ai-engine | localhost:8000 | FastAPI service |
| postgres | postgres:5432 inside Compose | Application data |
| redis | redis:6379 inside Compose | Sessions, quotas, cache and BullMQ |
| worker | Internal, health on container loopback port 4010 | Dispatch, import and index jobs |
| chroma | chroma:8000 inside Compose | Vector storage |

## Database and REST API

These endpoints require the connected Express service. The public Vercel demo does not serve an API. Locally use `http://localhost:3000/api` through Nginx. Send the session cookie, JSON request bodies and the `X-DevMind-Request: 1` header on writes. See [authentication](#configure-github-sign-in), [chat streaming](#streaming-repository-chat) and [developer tools](#repository-developer-tools).

For a disposable, seeded development stack, this example logs in and lists repositories without printing cookie values.

```sh
curl -fsS -c .devmind-cookies.local -H 'X-DevMind-Request: 1' -X POST http://localhost:3000/api/auth/demo
curl -fsS -b .devmind-cookies.local http://localhost:3000/api/repositories
curl -fsS -b .devmind-cookies.local -H 'X-DevMind-Request: 1' -X POST http://localhost:3000/api/auth/logout
```

| Method | Route under `/api` | Result |
| --- | --- | --- |
| GET | `/health`, `/health/ai`, `/health/ready` | Liveness, AI reachability and dependency readiness |
| POST | `/import` | HTTP 202 with the new repository. Poll its jobs before reading files |
| POST | `/repositories/:repositoryId/index`, `/retrieve`, `/answer` | Synchronize, search or answer within the owned repository |
| GET or POST | `/repositories/:repositoryId/tools/:tool` | List or generate documentation, bugs, complexity, tests or explanation reports |
| GET | `/repositories/:repositoryId/dependencies` | File nodes, references and unresolved imports |
| GET | `/repositories/:repositoryId/git/branches`, `/git/commits`, `/git/compare` | History and comparisons under the same repository prefix |
| POST | `/repositories/:repositoryId/git/summary`, `/git/reindex` | Summarize or synchronize a full base and target SHA pair |

The backend applies committed migrations with Prisma before listening. To populate the local workspace with three sample projects and run the database tests:

```shell
docker compose exec backend npm run db:seed -w backend
docker compose exec backend npm run test:integration -w backend
docker compose exec backend npm test -w backend
```

The seed creates missing projects and preserves existing records on repeat runs. Integration tests allocate a unique user, exercise real HTTP handlers and PostgreSQL constraints, then remove their records.

| Collection under /api | Operations |
| --- | --- |
| /repositories | Repository metadata CRUD |
| /import | POST a JSON object with a public HTTPS GitHub repository `url` |
| /repositories/:repositoryId/jobs | GET paginated history, POST an `index` or `import` kind, DELETE /:id to cancel |
| /repositories/:repositoryId/files | File path and content CRUD |
| /repositories/:repositoryId/conversations | Conversation CRUD |
| /conversations/:conversationId/messages | Message CRUD in insertion order |
| /repositories/:repositoryId/reports | Analysis report CRUD |
| /repositories/:repositoryId/documents | List generated documents |
| /conversations/:conversationId/turns | POST a question and save its cited answer atomically |

For CRUD collections use GET and POST on the collection and GET, PATCH or DELETE on the collection plus `/:id`. Lists accept `offset` and `limit` (default 50, maximum 100). Creation returns 201, deletion returns 204, invalid input returns 400, missing records return 404 and uniqueness conflicts return 409. Error responses include `error.message` and `error.requestId`.

Create a repository with `{"owner":"example","name":"project"}`, a file with `{"path":"src/index.js","content":"export default 1"}`, a conversation with `{"title":"Design questions"}`, a message with `{"role":"USER","content":"Explain the entry point"}`, or a report with `{"title":"Inventory","summary":"One source module"}`. Repository creation includes a workspace conversation. Repository deletion cascades to files, jobs, conversations, messages, reports and documents.

For host development, provide a reachable PostgreSQL URL in `DATABASE_URL` and run `npm run db:generate -w backend`, `npm run db:migrate -w backend` and optionally `npm run db:seed -w backend`. Compose supplies its own PostgreSQL connection settings internally. To create a migration against a dedicated development database, run `node --env-file=../.env scripts/prisma.js migrate dev --name change_name` from the backend directory. Keep migration SQL under version control.

The browser uses a same-origin proxy. Set `CORS_ORIGINS` to a comma-separated allowlist for separate browser clients. Structured JSON request logs include the request ID, route, status and duration. The workspace API is intended for local access.

## Repository question answering

Compose starts with `AI_PROVIDER=mock`. This deterministic lexical embedding and extractive answer provider needs no API key or network access outside the stack. For Gemini, set `AI_PROVIDER=gemini` and `GEMINI_API_KEY` in the root environment and recreate both the backend and AI containers. Source chunks are sent to Google for embedding in Gemini mode. Questions and selected excerpts are sent for generation. Keep the Gemini key and internal service token out of client configuration. The answer model default follows the [Gemini model migration guidance](https://ai.google.dev/gemini-api/docs/deprecations).

Signed-in clients can POST to `/api/repositories/:repositoryId/index` with an empty object, or to `/retrieve` and `/answer` beneath the same repository with `{"question":"Where is the entry point?","limit":5}`. An optional `path` restricts evidence to one file. The existing conversation turn endpoint saves its cited response. Retrieval and answer cache misses synchronize the current SQL snapshot before querying the AI engine. Repository deletion removes the vector collection before committing the SQL deletion.

FastAPI implements POST `/v1/repositories/{repository_id}/index` (a complete `files` array), POST `/retrieve`, POST `/answer` and DELETE `/index` under that repository. Repository calls require the backend bearer credential and authenticated owner's UUID in `X-DevMind-User`. Express verifies ownership before forwarding those identifiers. Local health probes use GET `/health` and `/health/ready`. Managed mode requires the service credential on every route. The Chroma collection is keyed by both UUIDs and retrieval also filters record metadata.

A source file accepts `path`, `content`, optional `language`, and optional `commit_sha` (the backend file API uses `commitSha`). Supply the actual Git commit when ingesting files. Legacy and local source without a SHA is labeled `uncommitted`. Line numbers are one-based and inclusive. Unchanged snapshots skip embedding; changed snapshots reuse unchanged chunks and remove stale IDs. Changing the embedding provider or model rebuilds the collection on its next synchronization. Incomplete writes leave the index unavailable for reading until a retry completes. The current Compose deployment uses a single AI worker and PostgreSQL row locks to serialize index operations for a repository.

Answers include `answer`, `provider`, `insufficient_evidence`, and a `citations` array with paths, revisions, exact source quotes and line ranges. The system prompt treats excerpts and paths as data. Gemini receives no tools. Answers are extractive. Gemini selects and categorizes relevant source excerpts. DevMind renders fixed labels and verified verbatim quotations only, discarding free-form model commentary. A citation establishes provenance; readers should still check whether the selected evidence answers their question.

| Environment setting | Default | Purpose |
| --- | --- | --- |
| GEMINI_MODEL / GEMINI_EMBEDDING_MODEL | gemini-3.5-flash-lite / gemini-embedding-001 | Answer and embedding models |
| AI_CHUNK_BYTES | 1000 | Maximum source bytes per chunk |
| AI_MIN_SCORE | 0.15 | Minimum cosine similarity |
| AI_INPUT_TOKENS / AI_OUTPUT_TOKENS | 8192 / 512 | Conservative prompt budget and generation cap |
| AI_TIMEOUT_SECONDS / AI_RETRIES | 15 / 2 | Per upstream request timeout and transient retries |
| AI_REQUEST_TIMEOUT_MS | 90000 | Backend deadline per AI call |

Snapshots support up to 1,000 files and 8 MB of UTF-8 source. Run `docker compose exec -T ai-engine python -m unittest discover -s tests -v` to exercise the offline provider against the local persistent Chroma server. Tests use fresh repository IDs and clean up their collections. For host-run AI development, set the environment variables in the Python process and point `CHROMA_URL` at a reachable Chroma v1 server.

## Streaming repository chat

In a repository, select AI chat, choose a conversation, or use the plus button to start another. Completed turns persist in PostgreSQL. Stop cancels the active request. Regenerating replaces the latest reply after its replacement finishes. Clicking a source reference opens the cited file and highlights its lines. References whose quoted text has changed are marked in the transcript.

The authenticated browser sends a POST to `/api/repositories/:repositoryId/conversations/:conversationId/stream` with the existing write header. Send `{"content":"Where is inventory calculated?"}`, optionally with a file path, or `{"regenerate":"assistant-message-uuid"}`. The SSE stream emits `status`, verified Markdown `delta` events, then `done` with persisted messages or `error`. FastAPI streams verified excerpts as they become available. The browser cancels using AbortController. A cancelled generation does not save a partial reply.

Redis enforces `CHAT_REQUESTS_PER_MINUTE` per user (default 20). History comes from the selected conversation and is bounded by `CHAT_CONTEXT_TOKENS` (default 2048), then fitted alongside evidence within `AI_INPUT_TOKENS`. UTF-8 byte counts conservatively bound text tokens.

## Configuration

The root `.env` sets host ports and PostgreSQL initialization values. Compose injects the PostgreSQL connection fields (`PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`), `REDIS_URL` and `AI_ENGINE_URL` into the backend, and `CHROMA_URL` into the AI engine. Data services use internal DNS names and have no published host ports. Application ports bind to loopback. Prisma builds its connection URL from these settings and encodes credentials.

## Develop locally

For host-run development, provide reachable PostgreSQL, Redis and Chroma instances. Compose keeps those ports private. Configure their addresses in the root `.env` and set the same `AI_SERVICE_TOKEN` in the FastAPI process environment. Use Node 24 and Python 3.13. At the root run `npm ci`, `npm run db:generate -w backend` and `npm run db:migrate -w backend`. In separate PowerShell terminals run the commands below.

```powershell
py -3.13 -m venv ai-engine/.venv
ai-engine/.venv/Scripts/python.exe -m pip install -r ai-engine/requirements.txt
ai-engine/.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir ai-engine --reload --port 8000
```

```shell
npm run dev:backend
```

```shell
npm run dev:frontend
```

On Unix use `python3.13` and `ai-engine/.venv/bin/python`. Vite proxies /api to the local backend. Both Node services read the root environment file. If changing `AI_PORT`, also pass that port to Uvicorn. Set `AI_ENGINE_URL` to override the local backend's default upstream. Stop the Compose stack first or choose different host ports.

## Developer tools and repository insights

### Repository developer tools

Open a repository and choose **Documentation generator**, **Bug detection**, **Complexity analyzer**, **Unit test generator**, or **Code explanation**. Select a file and inclusive line range for a function or class. Documentation also supports repository-wide generation. Each page keeps its own saved reports and provides Markdown copy and download actions.

The authenticated API accepts `POST /api/repositories/:repositoryId/tools/:tool` and lists saved results with `GET` on the same path. Tool names are `documentation`, `bugs`, `complexity`, `tests`, and `explanation`. Source selections use `{"selection":{"path":"src/math.py","start":1,"end":5}}`. Documentation takes a `document` of `README`, `Architecture`, `Installation`, `API`, or `Function`. Explanations take a `level` of `beginner`, `intermediate`, or `advanced`.

FastAPI validates model output against a per-tool schema. Python AST rules confirm specific syntax patterns. Gemini supplies estimates, documentation and suggestions using the selected source and repository-scoped retrieval. The offline provider produces labeled previews and returns a labeled test plan when it cannot infer a contract. Generated code is stored as report text. Tool generation shares the chat request limit and accepts `AI_TOOL_OUTPUT_TOKENS` (default 3000).

Run `npm run test:tools -w frontend` with Chrome installed, the Compose stack running, demo login enabled and `AI_PROVIDER=mock`. The browser test creates and removes its own repository. Run `docker compose exec -T ai-engine python -m unittest discover -s tests -v` for response-schema and analysis tests.

### Repository dependency graph

JavaScript, TypeScript, Python and CSS have parser adapters. The CSS adapter uses PostCSS to resolve local stylesheet imports.

Open **Dependencies** on a repository. File nodes use repository-relative paths. An arrow points from the importing file to its dependency. Select a node to inspect its exports, reference lines and source preview, or open the file in Monaco. Search and language filters work across the full graph. The viewer initially lays out 60 matching nodes and up to 240 connections with Dagre. **Show more** expands that window.

The authenticated `GET /api/repositories/:repositoryId/dependencies` endpoint parses stored source in a worker thread. The parser registry in `backend/src/services/dependencies/parsers.js` pairs each supported extension with a parser and resolver. Babel handles JavaScript and TypeScript. Lezer handles Python. Relative files, explicit JSON TypeScript path mappings and repository-root Python modules are supported. Package manifests, Node built-ins, and recognized Python library names supply external-module evidence. Computed imports, ambiguous paths and unrecognized package names remain visible in file details. Runtime import hooks, custom loaders and arbitrary build configurations are outside this analysis.

Internal cycles are identified on the full directed graph. A file with at least five incoming and outgoing connections combined is highlighted as highly connected. Run `npm test` for extraction and graph-generation tests, `npm run test:graph -w frontend` for layout and filtering, and `npm run test:graph:browser -w frontend` with Chrome and a running demo-enabled stack for browser integration.

### GitHub history and comparison

Open **Compare** on a public GitHub repository, browse branches and commit pages, and choose a base and target SHA. Selections persist while browsing pages and branches. File counts, line statistics and patch hunks come from the GitHub Compare API. On diverged branches, GitHub compares the common ancestor with the target. Monaco shows each available hunk with its original line numbers. Missing patches, clipped context and a file list at GitHub’s 300-file cap are labeled. [GitHub Compare API](https://docs.github.com/en/rest/commits/commits#compare-two-commits)

**Summarize changes** sends the available patch excerpts to the configured AI provider. Use the Gemini configuration above for a live review. **Re-index changed files** fetches target blobs, checks stored files against their base versions, updates renamed and removed paths, and synchronizes the vector index. This updates the changed text files only. An empty workspace receives the files changed by that comparison. Subsequent updates must start from the last synchronized SHA. A divergent history, capped file list, local conflict, binary file or oversized file prevents the update.

GitHub reads use public REST endpoints without credentials. Rate-limit responses include a retry interval. Run `docker compose exec -T backend npm run test:integration -w backend` for mocked GitHub integration tests and `npm run test:history:browser -w frontend` for the Chrome diff-viewer check against a demo-enabled, seeded stack.

## Deployment and configuration

The [Vercel project](docs/vercel.md) builds `frontend` with Node 24, `npm run build:vercel` and output directory `dist` on pushes to `main`. Leave `DEVMIND_BACKEND_ORIGIN` unset for browser-only mode. Configure it only after verifying a trusted HTTPS backend and matching OAuth callback. The Render and managed-service configurations below are deployment options, not currently running services.

For Render, see the [three-service Blueprint and local rehearsal](docs/render.md). The Blueprint targets paid compute. It does not deploy a frontend or provision managed databases.

For Neon, Upstash Redis, Chroma Cloud and Gemini, follow the [managed deployment guide](docs/cloud.md). Use [compose.cloud.yaml](compose.cloud.yaml) by itself with [the managed template](.env.production.example). The [development template](.env.development.example) keeps PostgreSQL, Redis and Chroma local. The production overlay below is for self-hosted data services only.

For production use a dedicated host or project name, external HTTPS termination, a trusted GitHub OAuth app and a private environment file. Use Compose 2.24.4+ for the production port resets. Set the values below in `.env.production` and keep it out of version control. Provision independent credentials from your secret manager. Configure the proxy to forward the same origin including `/api` to the loopback frontend port and preserve streaming. The backend and AI ports stay internal. The production overlay disables demo authentication, selects Gemini, restarts services and selects runtime image stages without test packages.

| Setting | Purpose |
| --- | --- |
| `APP_ORIGIN`, `CORS_ORIGINS` | Canonical public HTTPS origin and optional comma-separated trusted origins |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Server-side OAuth credentials |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Database initialization and backend connection |
| `AI_SERVICE_TOKEN` | Private shared credential for API and worker requests to FastAPI |
| `AI_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_EMBEDDING_MODEL` | Mock or Gemini provider, generation and embedding settings |
| `FRONTEND_PORT`, `BACKEND_PORT`, `AI_PORT` | Host bindings, default 3000, 4000 and 8000 for development |
| `NODE_ENV`, `ENABLE_DEMO_LOGIN` | Development login requires development and true |
| `DB_POOL_SIZE`, `REDIS_URL`, `DATABASE_URL`, `AI_ENGINE_URL`, `CHROMA_URL` | Pool size and host-run service addresses. Compose supplies internal addresses |
| `API_REQUESTS_PER_MINUTE`, `AUTH_REQUESTS_PER_MINUTE`, `GRAPH_REQUESTS_PER_MINUTE`, `CHAT_REQUESTS_PER_MINUTE`, `AI_REQUESTS_PER_DAY` | Redis-backed quotas |
| `AI_RETRIES`, `AI_TIMEOUT_SECONDS`, `AI_REQUEST_TIMEOUT_MS` | Provider retry count, provider timeout and backend AI request timeout |

```shell
docker compose -p devmind-prod --env-file .env.production -f compose.yaml -f compose.production.yaml config --quiet
docker compose -p devmind-prod --env-file .env.production -f compose.yaml -f compose.production.yaml up -d --build --wait
```

Use a separate port or stop the development stack before deploying. Back up PostgreSQL, Chroma and Redis volumes before upgrades. Express applies committed migrations during startup. The worker waits for API readiness. Verify the public readiness route and OAuth callback before opening traffic. For host-run development the API embeds the worker by default. Start a standalone worker with `npm run dev:worker` only when `EMBEDDED_WORKER=false` is set for that API.

### Troubleshooting

| Symptom | Check |
| --- | --- |
| Services fail to start | Run `docker compose ps -a` and `docker compose logs --tail=60 backend worker ai-engine`. Check port conflicts and existing database credentials. |
| Import remains queued | Check worker health, Redis and GitHub rate-limit messages. Cancel and retry from Workspace after correcting connectivity. |
| No sample button | Sign out, enable development demo and mock AI, recreate services, then use the demo login. |
| 401 or 403 | Use one hostname consistently, verify APP_ORIGIN, sign in again and include the write header. |
| 429 | Wait for the Retry-After interval. Shared demo sessions use the same user quota. |
| No citations | Confirm indexing completed and query an identifier present in source. Check `/api/health/ready` and the embedding configuration. |
| Browser checks fail | Install Chrome, seed the development stack and set DEVMIND_TEST_URL if the frontend is on another port. |

### Operations

The dedicated worker container runs BullMQ with concurrency two. PostgreSQL records pending work and permits one active job per repository. Redis uses the same UUID for delivery and retries. Imports use fixed GitHub REST endpoints, reject redirects, skip symlinks, common build directories and selected credential and binary filenames, and never execute source. The workspace shows progress, cancellation and retry controls. The worker retries transient errors up to three total attempts with exponential delays and honors GitHub retry intervals. A retry can reuse fetched blobs for two hours. GitHub’s public request quota may delay large imports.

Source limits are 500,000 UTF-8 bytes per file, 1,000 files and 8 MB per workspace. Try smaller repositories if a snapshot exceeds these limits. The default authenticated request budget is 300 per minute, with 12 graph requests per minute and 20 AI or indexing requests per minute, up to 500 per day. Authentication routes use a separate 120-request limit per minute per connecting address. See `.env.example` to tune budgets and the Prisma pool.

Metadata expires after five minutes. Retrieval, answer and commit-summary results expire after three minutes. Redis keys include the authorized user, repository, commit, SQL revision, model settings and a digest of the input. Database triggers advance the revision on source or repository mutations. Old entries expire automatically. Keep backend model settings aligned with FastAPI when running outside Compose.

Use `GET /api/health/ready` for a PostgreSQL, Redis and AI readiness probe. FastAPI checks Chroma and provider configuration at `/health/ready`. Run `npm run test:jobs -w frontend` against a demo-enabled development stack for duplicate submission, cancellation and completion checks.

## Test results

Audit date **14 December 2026**. The table counts distinct checks once. The live GitHub import is opt-in and is excluded from routine CI.

| Suite | Passed | Environment |
| --- | ---: | --- |
| Node backend unit | 14 | Connection policies, import limits, jobs, caching, parsing and health |
| Backend integration | 9 | Real PostgreSQL and Redis, simulated GitHub OAuth and history |
| Jest and Supertest | 3 | Session and repository API |
| Vitest and React Testing Library | 3 | Browser components |
| Python and FastAPI | 22 | Local Chroma, owner isolation and mocked provider contracts |
| Frontend regression | 8 | Workspace, queue, graph, tools, history and chat |
| Playwright connected workflow | 1 | Local containers, offline sample and mock AI |
| Playwright public demo | 5 | Desktop, mobile, limits, navigation, themes, error handling and session recovery |
| Playwright external import | 1 | Local stack with real GitHub public data, mock AI and a new login |

Check [GitHub Actions](https://github.com/abhicode-05/DevMind/actions) for individual revisions. For the external test, use an isolated development stack with the mock provider and no existing `octocat/Hello-World` workspace. It imports the public repository, checks indexing, comparison, retrieval and history, then deletes its own import.

```powershell
$env:TEST_PUBLIC_GITHUB='1'
npm run test:e2e -- e2e/github-public.spec.mjs
```

## Known limitations

- The public demo stores mock results in session storage. Signing out clears the sample. Real repository import, server-side chat history, OAuth and Gemini are unavailable on this URL.
- The connected stack was tested locally. Live GitHub OAuth, Gemini, Neon, Upstash, Chroma Cloud and Render were not verified end to end. Do not treat the sample as a production availability check.
- GitHub rate limits and omitted patches can restrict imports and comparisons. Static analysis cannot resolve every dynamic reference. Review generated findings and tests before use.
- Monaco is lazy-loaded but its editor bundle exceeds Vite's chunk warning threshold. The Python suite also reports a Starlette/AnyIO deprecation warning.

## Future improvements

1. Validate managed credentials and OAuth in a separate staging environment, then exercise backup restoration and worker recovery.
2. Measure queue latency and indexing costs across repository sizes before increasing the current import limits.
3. Reduce initial editor downloads and expand keyboard, screen reader and mobile browser coverage.

## Automated checks

The CI definition is in [ci.yml](.github/workflows/ci.yml). It installs from the lockfile, lints, builds, creates temporary credentials, starts all seven services and exercises the following suites. Run them on a dedicated seeded demo stack to keep test data and quotas separate. Set `CHAT_REQUESTS_PER_MINUTE=100` before starting that stack for repeated test runs.

| Command | Coverage |
| --- | --- |
| `npm run lint` | Oxlint for JavaScript and JSX |
| `npm test` | Node unit tests |
| `npm run test:ui` | Vitest and React Testing Library for citations, sanitization, progress and recovery |
| `npm run test:api` | Jest and Supertest against the running API via Nginx |
| `docker compose exec -T ai-engine python -m pytest -q -p no:cacheprovider` | FastAPI, retrieval, chunking, owner isolation, provider contracts and validation |
| `npm run test:regression` | Existing Node and browser suites, in sequence |
| `npm run test:e2e` | Playwright login through offline import, indexing, chat, generated reports, graph and diff |

Set `DEVMIND_TEST_URL` for a custom frontend URL. Set `CAPTURE_DOCS=1` when running the Playwright workflow to refresh the four screenshots. The test deletes its own sample repository after completion. Use `POST /api/import` with `{"sample":true}` in a mock development session to start the same sample import via HTTP. The response is 202. Poll `GET /api/repositories/:repositoryId/jobs?limit=1` for status, progress, attempts and any error. Use `GET /api/repositories/:repositoryId/files?metadata=true` for paths without source bodies.

For a local verification run, use Node 24, Docker Desktop in Linux container mode, Chrome and the development demo with `AI_PROVIDER=mock`. Keep an existing `.env`. On a fresh checkout follow **Run all seven services** above to set the two independent secrets. Run the commands below from the repository root. Seeding creates the sample projects for the demo account.

```powershell
npm ci
npm run db:generate -w backend
docker compose config --quiet
docker compose up -d --build --wait
docker compose exec -T backend npm run db:seed -w backend
Invoke-RestMethod http://localhost:3000/api/health/ready
npm exec --yes --package=oxlint@1.97.0 -- oxlint backend frontend --deny-warnings
docker compose exec -T backend npm run test:integration -w backend
docker compose exec -T ai-engine python -m unittest discover -s tests -v
node --test frontend/tests/workspace.test.mjs frontend/tests/dependency-layout.test.mjs
node --test frontend/tests/chat-browser.test.mjs
npm run test:jobs -w frontend
npm run test:graph:browser -w frontend
npm run test:history:browser -w frontend
npm run test:tools -w frontend
```

For Python lint on Windows, create the virtual environment with `py -3.13 -m venv ai-engine/.venv` if needed. Run `ai-engine/.venv/Scripts/python.exe -m pip install ruff==0.17.7`, then `ai-engine/.venv/Scripts/ruff.exe check ai-engine/app ai-engine/tests --target-version py313`.

#### Manual verification

1. Open [the login page](http://localhost:3000/login), select **Open development demo**, then open **vector-lab**. In **Source**, select `src/handler.py`. Confirm the explorer loads metadata first and requests the selected file body in the browser Network panel.
2. In **AI chat**, ask “Where is describe defined?” Open a citation, verify the highlighted lines in Monaco and reload the conversation. In **Dependencies**, select a module and open its source.
3. Generate and export a report. Refresh and reopen the saved result. Check that **Re-index source** shows progress and completes. Cancel a running job and retry to confirm the workspace remains usable.
4. Import `https://github.com/octocat/Hello-World` once, wait for completion, and open its README. Use **Compare** to select an older base and newer target and inspect the highlighted patch. GitHub access requires network connectivity.
5. Sign out and reopen the dashboard. Confirm the login screen appears. The backend integration suite checks restricted access, request validation and cache invalidation after file edits.

#### Local build and smoke checks

```shell
npm test
npm run build
docker compose config --quiet
```

With the stack running, check the following from PowerShell:

```powershell
Invoke-RestMethod http://localhost:3000/api/health
Invoke-RestMethod http://localhost:3000/api/health/ai
Invoke-RestMethod http://localhost:8000/health
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT 1"'
docker compose exec redis redis-cli ping
docker compose exec ai-engine python -c "import os, urllib.request; print(urllib.request.urlopen(os.environ['CHROMA_URL'] + '/api/v2/heartbeat', timeout=3).read())"
```

The first three endpoints report `status: ok` when the corresponding service responds. The AI proxy returns HTTP 503 if FastAPI fails its check. Backend and AI liveness are independent of storage. The last three commands check PostgreSQL, Redis and Chroma directly.
