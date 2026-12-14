# DevMind frontend

[Open the public demo](https://devmind-rho.vercel.app) and choose **Explore live demo**. The sample runs entirely in one browser tab. It includes two simulated revisions, a sample import, code viewing, cited mock chat, reports, an interactive graph and diffs. No provider key is needed. Exiting clears the sample session. Each session supports 30 mock requests, two repository copies and six conversations per copy. These browser limits bound storage. The demo has no provider client and makes no billable AI requests.

## Production project

The Vercel project uses the GitHub repository `abhicode-05/DevMind`, branch `main`, root `frontend`, Node 24, Vite and output directory `dist`. Keep access to files outside the root enabled for the npm workspace lockfile. [The routing configuration](../frontend/vercel.ts) keeps React Router refreshes on the SPA and excludes API and asset paths.

Vercel runs `npm run build:vercel`. Without a backend origin, Vite builds in showcase mode and leaves real login disabled. To switch to connected mode after an API is deployed:

1. Set the Express production `APP_ORIGIN` to `https://devmind-rho.vercel.app`. Keep `NODE_ENV=production` and `ENABLE_DEMO_LOGIN=false`. Same-origin API traffic needs no additional CORS origins. Use exact HTTPS origins for any additional trusted clients.
2. The GitHub OAuth homepage is `https://devmind-rho.vercel.app`. The registered callback is `https://devmind-rho.vercel.app/api/auth/github/callback`. Configure the client ID and a newly generated secret on Express only.
3. In Vercel's production settings set `DEVMIND_BACKEND_ORIGIN` to the trusted public HTTPS origin of Express, without a path or trailing slash. Redeploy. The connected build selects production mode and proxies `/api/*` to Express, including OAuth redirects and streaming chat. Never use a client-exposed variable for credentials.
4. Check that `/api/health/ready` responds successfully, then test GitHub login, refresh, import and logout. Check that an expired or signed-out session returns to login. The host-only session cookie uses Secure, HttpOnly and SameSite=Lax in production. Writes require the DevMind request header and pass origin validation.

## Verify the public site

From a checkout with Node 24 and Chrome, run `npm ci` and the following PowerShell commands.

```powershell
$env:DEVMIND_TEST_URL='https://devmind-rho.vercel.app'
$env:SHOWCASE_ONLY='1'
npm run test:e2e -- e2e/showcase.spec.mjs
```

For a local showcase rehearsal, leave `DEVMIND_BACKEND_ORIGIN` unset, run `npm run build:vercel -w frontend` and set `SHOWCASE_PREVIEW=1` before running the test. The preview uses its own port. Unset `SHOWCASE_PREVIEW` and `SHOWCASE_ONLY` before testing the seeded development Compose stack.
