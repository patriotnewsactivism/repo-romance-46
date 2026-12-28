# RepoFinisher Architecture

## Production topology

This is the authorized target. Deployment evidence and outstanding cutover requirements are tracked in `PROJECT_STATE.md`.

```text
Browser
  |
  v
Vercel
  React/Vite frontend
  portfolio.donmatthews.live
  |
  | first-party bearer token
  v
Contabo
  repofinisher-api
  api.portfolio.donmatthews.live (Caddy HTTPS proxy)
  |
  +------> Postgres (auth, durable sessions, encrypted credentials)
  |
  +------> GitHub API / GitHub Actions
  |
  +------> configured AI/research providers

Postgres durable completion sessions
  |
  v
Contabo
  repofinisher-worker
  persistent polling + lease/heartbeat claims
  |
  +------> GitHub branches / draft PRs / CI evidence
```

## Frontend

`artifacts/repo-finisher` is a React/Vite SPA deployed on Vercel.

The frontend:

- authenticates through first-party `/api/auth/*`;
- starts GitHub OAuth through the Contabo API;
- receives an API-issued session token;
- sends that bearer token to the Contabo API;
- never receives database URLs, signing, encryption, or provider secrets.

## API/control plane

`artifacts/api-server` is a persistent Express service deployed on Contabo.

Responsibilities include:

- authenticated API operations;
- repository analysis;
- preferences/provider orchestration;
- trusted Postgres operations;
- exact-plan generation;
- repository-write control;
- durable session creation/status;
- CI/runtime evidence collection.

Health endpoint:

`GET /api/healthz`

The health payload includes `status`, `version`, and the deployed `commit` when `GIT_SHA` or an equivalent build variable is present.

## Persistent worker plane

`artifacts/api-server/src/persistent-worker.ts` is the Contabo worker entrypoint.

The worker polls active `repo_completion_sessions` from Postgres and passes each candidate through the existing `processCompletionSession` lease logic.

The existing worker contract protects against duplicate execution through:

- `worker_token`;
- `lease_expires_at`;
- heartbeat state;
- stale-base verification;
- persistent branch/PR/run state.

Production API configuration uses:

`REPOFINISHER_WORKER_MODE=persistent`

This tells the API to leave durable work queued for the persistent worker instead of depending on an in-process task.

## Authentication

First-party auth is the identity provider.

GitHub OAuth flow:

1. frontend calls the Contabo `/api/auth/github/start` route;
2. GitHub redirects to `/api/auth/github/callback` on the API/public origin;
3. the API completes the OAuth exchange and issues a session token;
4. the browser returns to `/auth/callback` on the frontend;
5. the frontend stores the session and persists the GitHub connection through the trusted API path.

GitHub Client ID/Secret are configured on the Contabo API as `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET`, not on Vercel.

## Data and secrets

Postgres stores user/session/application state. Canonical schema lives in `lib/db/migrations` and is applied with `node lib/db/migrate.mjs`. `supabase/migrations` is historical.

Contabo loads server-only runtime environment variables from a restricted `runtime.env` file; `deploy/contabo/compose.yml` starts Postgres, migrations, the API, worker and Caddy.

Vercel stores browser-safe build/runtime variables.

Do not cross these trust boundaries.

## Apex ↔ Think Tank self-heal loop

A scheduled GitHub Actions workflow (`.github/workflows/apex-thinktank-sync.yml`, code in `scripts/src/apex-sync/`) is the only automation that writes to another repository. It reads Apex component health with a read-only token, debates a minimal patch with Think Tank, verifies it locally, and opens a draft PR in Apex. It does not touch the Vercel frontend, the Contabo API/worker, or Postgres state. Details and gates: [`APEX_THINKTANK_LOOP.md`](APEX_THINKTANK_LOOP.md).

## Legacy infrastructure

Railway, Cloud Run, Cloud Run Jobs, Netlify, Render, and the former Supabase Auth/Vault runtime are retired. Legacy files may remain temporarily for migration history or cleanup, but active code, CI, documentation, and operations must target Vercel/Contabo/Postgres.
