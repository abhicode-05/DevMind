# Managed deployment

Use [compose.cloud.yaml](../compose.cloud.yaml) on a Docker host with a TLS reverse proxy. It starts a one-shot migration task, Express, a separate BullMQ worker, FastAPI and Nginx. The database, Redis and vectors live with the providers. Only Nginx binds a host port, on loopback. Use a separate database, Redis instance, Chroma database and secrets for each environment.

## 1. Choose a configuration

For development, follow the [quick start](../README.md#offline-quick-start). [The development template](../.env.development.example) mirrors the existing local example with `DEPLOYMENT=local`. Local Docker uses private service DNS, named volumes and mock AI. The self-hosted production overlay continues to use those data containers.

For managed services, use a private checkout and Node 24. Run this once from the root. It generates an independent backend-to-AI token, creates a new file with restricted Unix permissions and refuses to overwrite an existing file.

```sh
node -e "const fs=require('node:fs'),key=require('node:crypto').randomBytes(32).toString('hex');fs.writeFileSync('.env.cloud',fs.readFileSync('.env.production.example','utf8').replace('AI_SERVICE_TOKEN=','AI_SERVICE_TOKEN='+key),{flag:'wx',mode:0o600})"
git check-ignore .env.cloud
```

On Windows restrict access to your account. Use your host's secret manager in production. Fill the file privately. Single-quote values containing dollar signs in Compose env files. Shell variables override env-file values, so start with a clean shell. Never print resolved configuration, put secrets in a frontend variable or upload this file. Compose passes values as container environment variables accessible to administrators of the Docker host.

## 2. Provision a test environment

Choose regions near the application. Start with disposable resources and synthetic data. Check billing, data residency, provider access controls and outbound networking before sending any repository content.

### Neon PostgreSQL

1. In [Neon Console](https://console.neon.tech/), choose **New Project**, set the name, region and PostgreSQL version (16 matches development). Create the project and select the intended test branch.
2. Open **Connect**. Select a database and role, choose a PostgreSQL connection string and turn on **Connection pooling**. Put the URI containing `-pooler` in `DATABASE_URL`. Use the Prisma 6 connection format with `sslmode=require`. Keep special characters in credentials percent-encoded.
3. Select the same branch and database, turn pooling off and copy the direct URL into `DIRECT_URL`. Use a migration role with schema creation and alteration privileges. If using a separate runtime role, grant access to the schema, tables and sequences including future objects. Verify both URLs point to the same schema. The migrator checks the host pair, database and schema before invoking Prisma.
4. Set `DB_POOL_SIZE=5` initially. This is per Node process, so a single API and worker can open ten pooled connections plus a direct migration connection. Size the total across replicas against the provider limit. The runtime enforces TLS with certificate verification and limits connection, pool and socket waits to 10, 10 and 30 seconds. Direct migration sockets allow 120 seconds. Startup retries the database connection four times in total.

See [Neon and Prisma](https://neon.com/docs/guides/prisma) and [Prisma 6 PostgreSQL parameters](https://www.prisma.io/docs/orm/v6/overview/databases/postgresql). DevMind uses `DIRECT_URL` for the unpooled connection.

### Upstash Redis and BullMQ

1. In [Upstash Console](https://console.upstash.com/), open **Redis → Create Database**. Choose a dedicated instance and primary region near the worker. Leave **Eviction** disabled. Use a single primary region for this workload. Budget for a continuously running worker, SQL dispatch, connections, health polling and queue commands even when idle.
2. Open the database's **Details** tab. Use the native Redis endpoint, port and read/write password from the TLS connection section. Set `REDIS_URL` to the private URI in the form `rediss://default:<percent-encoded-password>@<endpoint>:<port>/0`. Do not use the REST URL or REST token. Allow outbound TCP to the displayed port. Both Node clients verify the server certificate and hostname.
3. Check memory limits, command quotas and concurrent connection allowances for all replicas. The worker needs an additional blocking connection. Upstash recommends a fixed plan for predictable BullMQ usage. Monitor rejected writes and leave room for sessions, caches and queue retention.
4. Run the Redis probe below. It exercises PING, expiring keys, GETDEL, Lua, deduplication, progress updates, delayed retry, worker wakeup, job lookup and cleanup in a generated queue. Confirm eviction is off in the dashboard even when INFO omits the policy. The browser job test covers application cancellation locally.

[Upstash documents BullMQ support](https://upstash.com/docs/redis/integrations/bullmq) over native Redis. The [REST command matrix](https://upstash.com/docs/redis/features/restapi) excludes blocking sorted-set commands such as BZPOPMIN. [BullMQ recommends noeviction](https://docs.bullmq.io/guide/connections). If the account lacks native TCP, required commands or eviction controls, stop before rollout. A proposed alternative is a dedicated TLS-enabled Redis 7 service with noeviction and support for blocking operations, Lua and streams. Changing providers would require a reviewed hostname policy update and the same probes. There is no automatic fallback.

### Chroma Cloud

1. Sign in to [Chroma Cloud](https://trychroma.com/), select the team or tenant, open **Databases**, create a database and choose a [supported region](https://docs.trychroma.com/cloud/getting-started).
2. From the database connection details, copy the tenant identifier into `CHROMA_TENANT` and the database name into `CHROMA_DATABASE`. Use letters, digits, hyphens and underscores. Set `CHROMA_REGION` to `aws-us-east-1` or `gcp-europe-west1` to match the database.
3. Generate a new key for the intended database under **API Keys** and store it as `CHROMA_API_KEY`. Grant only the collection listing, creation, modification, query, upsert and deletion access required by this application. No client-side key or manually created collection is needed.

FastAPI selects a fixed regional HTTPS host, sends the [Chroma token header](https://docs.trychroma.com/reference/chroma-api/collection/create-collection) and uses one persistent cosine collection per owner and repository. Query filters also check both identifiers. Synchronization observes [Cloud quotas](https://docs.trychroma.com/cloud/quotas-limits) of 300 results per page and 300 records per deletion. Model changes require reindexing. A different region or database does not inherit old vectors.

### Google Gemini

1. In [Google AI Studio](https://aistudio.google.com/app/apikey), select or import the intended Google Cloud project. Open **API keys → Create API key**, choose the project and create a server-only key. Restrict access to the Gemini API using the available project controls. Confirm quota and billing for both models.
2. Set `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-3.5-flash-lite` and `GEMINI_EMBEDDING_MODEL=gemini-embedding-001`. Confirm [model availability](https://ai.google.dev/gemini-api/docs/models) for your project. The client also supports the [Embedding 2 input format](https://ai.google.dev/gemini-api/docs/embeddings). Keep model settings aligned across services and reindex after switching embedding models.
3. Leave `AI_PROVIDER=gemini` and use the generated `AI_SERVICE_TOKEN`. The default upstream timeout is 15 seconds per HTTP operation with two retries for transient non-streaming failures. Express bounds each AI request to 90 seconds. Streaming failures are surfaced to the caller without replaying partially delivered output.

### Public origin and OAuth

Set `APP_ORIGIN` to the HTTPS origin without a trailing slash. In GitHub **Settings → Developer settings → OAuth Apps**, register that origin and the callback path `/api/auth/github/callback`. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in the private environment. Keep `NODE_ENV=production`, `ENABLE_DEMO_LOGIN=false` and `DEPLOYMENT=managed`. Only Express receives OAuth credentials. Reverse proxy the same origin, including streaming requests, to `127.0.0.1:3000` or the selected `FRONTEND_PORT`.

## 3. Verify before migrating

Use the entire [production template](../.env.production.example). All required fields must be filled for Compose interpolation. For probe-only testing without an OAuth app, use a reserved HTTPS test origin and temporary random OAuth values in the test environment only. The probes bypass the web application. Never start a public deployment with test values.

```sh
docker compose --env-file .env.cloud -f compose.cloud.yaml config --quiet
docker compose --env-file .env.cloud -f compose.cloud.yaml build
docker compose --env-file .env.cloud -f compose.cloud.yaml run --rm --no-deps migrate node backend/scripts/probe.js direct
docker compose --env-file .env.cloud -f compose.cloud.yaml run --rm --no-deps backend node backend/scripts/probe.js
docker compose --env-file .env.cloud -f compose.cloud.yaml run --rm --no-deps ai-engine python -m app.probe
```

These override the service entry commands and do not run migrations. Both SQL checks are read-only. The Redis probe uses a temporary queue and expiring key. The AI probe uses short synthetic inputs, performs billable inference and embedding requests, writes and retrieves a temporary collection, checks isolation and deletes it. If interrupted, inspect the test database for abandoned probe resources. A failed check exits nonzero. Stop on failure and verify URL type, region, key privileges, quotas, DNS, firewall and TLS trust before retrying.

## 4. Deploy

Back up the target database and verify the selected branch first. Use the intended production credentials and HTTPS configuration. A deployment applies committed SQL through `prisma migrate deploy` in the one-shot service. Express waits for successful completion. The worker waits for Express readiness. Do not run development seeds against production.

```sh
docker compose --env-file .env.cloud -f compose.cloud.yaml up -d --build --wait --wait-timeout 420
docker compose --env-file .env.cloud -f compose.cloud.yaml ps -a
curl -fsS http://127.0.0.1:3000/api/health/ready
curl -fsS http://127.0.0.1:3000/api/health/ai
```

Expect a successful exit from the migration task and healthy application services. Readiness checks PostgreSQL, Redis and the AI engine including an authenticated Chroma collection listing. It validates Gemini settings without spending generation tokens. Run the explicit probe for live Gemini access. Confirm OAuth, import a permitted sample and inspect indexing, citations and history before opening traffic. Existing local databases and repositories are not copied by this setup.
