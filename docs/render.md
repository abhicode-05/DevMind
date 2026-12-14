# DevMind on Render

[render.yaml](../render.yaml) defines three paid Docker services from [abhicode-05/DevMind](https://github.com/abhicode-05/DevMind) on `main`. All use the repository root as the build context. The proposed Virginia location matches the US Chroma region. Confirm data residency, latency, memory and [current pricing](https://render.com/pricing) before applying. Each service uses one `0.5c-512mb` instance. At $7 each, that is $21/month base compute plus any platform, usage, network, provider and tax charges. Do not apply this Blueprint without cost approval.

| Service | Build and start | Exposure and health |
| --- | --- | --- |
| devmind-api | backend/Dockerfile, then `node backend/src/server.js` | Public Render HTTPS. Listens on `0.0.0.0:$PORT`. Readiness at `/api/health/ready` |
| devmind-ai | ai-engine/Dockerfile, Uvicorn via Docker CMD | Private service. Render discovers the listening port. Every HTTP route requires the service bearer token in managed mode |
| devmind-worker | backend/Dockerfile, then `node backend/src/worker.js` | Background worker with two concurrent jobs and a loopback-only HTTP check on port 4010 |

Render terminates public TLS. Service discovery supplies the AI host and port on the [private network](https://render.com/docs/private-network). API and worker send the same generated bearer token via private HTTP with redirects disabled. This link has no application-level TLS. If policy requires end-to-end TLS, configure a verified HTTPS upstream with `AI_ENGINE_URL` and remove `AI_ENGINE_HOSTPORT` before deployment. No public AI endpoint is required. Never expose port 8000 via a public proxy.

## Rehearse without Render

Use Docker Compose 2.24.4 or later, Node 24, Chrome and a disposable local project. Do not use cloud credentials or production data. Follow the [offline quick start](../README.md#offline-quick-start) to generate a local environment. These commands use the default local ports, so stop any conflicting stack first.

```sh
npm ci
docker compose -p devmind-rehearsal -f compose.yaml -f compose.render-test.yaml up -d --wait postgres redis chroma
docker compose -p devmind-rehearsal -f compose.yaml -f compose.render-test.yaml build
docker compose -p devmind-rehearsal -f compose.yaml -f compose.render-test.yaml run --rm --no-deps backend npm run db:migrate -w backend
docker compose -p devmind-rehearsal -f compose.yaml -f compose.render-test.yaml run --rm --no-deps backend npm run db:seed -w backend
docker compose -p devmind-rehearsal -f compose.yaml -f compose.render-test.yaml up -d --wait
npm run test:api
npm run test:jobs -w frontend
npm run test:e2e
docker compose -p devmind-rehearsal -f compose.yaml -f compose.render-test.yaml down
```

The rehearsal runs production image stages with development login, mock inference, local storage and a private DNS alias. Express uses PORT 4000 despite BACKEND_PORT 3999. FastAPI binds to 10001 on the private network. The independent Python tests cover managed-mode authentication. This rehearsal cannot verify Render networking, HTTPS, billing, live cloud permissions or GitHub OAuth.

## Deployment checklist after approval

1. Review and publish the complete managed-service and Render changes to the repository's `main` branch. Check that GitHub Actions passes. Give Render's GitHub integration access to this repository. Do not grant access to unrelated repositories.
2. Prepare a dedicated Neon branch, native Upstash Redis with eviction disabled, Chroma database and Gemini project using the [provider instructions and probes](cloud.md). Keep API, AI and worker in the same Render workspace and region. Change `CHROMA_REGION` if required. Local data and vectors are not copied.
3. Prepare a frontend origin with HTTPS. Proxy the entire `/api` path to the Render API without buffering SSE or logging credentials. Preserve cookies. Register the frontend origin plus `/api/auth/github/callback` in GitHub OAuth. The browser uses same-origin sessions. A direct API address alone does not host the dashboard.
4. In the [Render Dashboard](https://dashboard.render.com/), choose **New → Blueprint**, connect the GitHub repository, select `main` and the root `render.yaml`. Review every service and plan before applying. The Blueprint prompts for the values below. Use the dashboard's secret fields. Never commit environment files or put secrets in build commands.

| Scope | Manually supplied values |
| --- | --- |
| devmind-api | `APP_ORIGIN` (canonical frontend HTTPS origin without trailing slash), `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, pooled `DATABASE_URL`, direct `DIRECT_URL` and native TLS `REDIS_URL` |
| devmind-ai | `CHROMA_TENANT`, `CHROMA_DATABASE`, `CHROMA_API_KEY`, `GEMINI_API_KEY` |
| devmind-worker | None. References the API's pooled database and Redis settings and the private AI service |

The AI service generates `AI_SERVICE_TOKEN`. Both Node processes reference it. Shared model settings live in the non-secret environment group. Keep demo login and the API's embedded worker disabled. On Render the API pre-deploy command and runtime share environment variables, so the API service has access to `DIRECT_URL`. The worker only receives the pooled URL. Update manually supplied secrets through Render on later deployments. The [Blueprint specification](https://render.com/docs/blueprint-spec) explains initial-only secret prompts.

5. Back up the selected database and confirm the migration target before applying. The API uses `npm run db:migrate -w backend` as a [pre-deploy command](https://render.com/docs/deploys#pre-deploy-command). Keep schema changes compatible with the previous worker because services can roll out independently. Never seed production. Later `main` deployments wait for passing checks via `autoDeployTrigger: checksPass`.
6. Copy the assigned HTTPS URL from the web service dashboard. Confirm its deployed Git SHA matches the worker and AI service. Set `API_URL` to that URL without a trailing slash.

```sh
curl -fsS "$API_URL/api/health"
curl -fsS "$API_URL/api/health/ai"
curl -fsS "$API_URL/api/health/ready"
```

The first checks Express, the second checks authenticated AI reachability and the third checks PostgreSQL, Redis and AI readiness including Chroma. The API never returns the internal hostname or key. In the worker shell run `node -e "fetch('http://127.0.0.1:4010/health').then(async r=>{console.log(await r.json());process.exitCode=r.ok?0:1})"`. A web health check alone cannot prove worker progress or Gemini inference.

7. With an authorized test account, sign in through the frontend and import a small approved public repository. Confirm the SQL job progresses to 100% and the worker logs `index_completed`. Ask a question about a known function, open its citation and verify the answer uses Gemini. Check history and files after a fresh login and an API restart. Inspect provider usage for embedding and generation calls. Verify a second account cannot access the repository. Do not run demo tests on the public deployment.

## Operations

The API drains HTTP connections on SIGTERM, and Uvicorn has a 105-second grace window. Worker jobs have a 260-second deadline inside Render's 300-second termination window. Idle workers stop reconnecting during shutdown. Inspect structured lifecycle events and queue progress. Monitor memory for larger repositories, queue depth, Redis command counts, failed requests, Chroma quotas and Gemini usage. If a rollout fails, check the pre-deploy status and provider access before retrying. Rolling back application code does not revert database migrations.
