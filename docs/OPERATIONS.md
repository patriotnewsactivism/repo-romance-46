# RepoFinisher Production Operations

## Production surfaces

- Frontend: Vercel project `repo-romance-46`, `https://portfolio.donmatthews.live`.
- API: Contabo, container `api`, `https://api.portfolio.donmatthews.live`, health `/api/healthz`.
- Worker: Contabo, container `worker`, `node artifacts/api-server/dist/persistent-worker.mjs`; no public port.
- Data/auth: self-hosted Postgres, first-party `/api/auth/*`.

Deployment configuration is `deploy/contabo/compose.yml`. Caddy is the only public reverse proxy, terminates TLS and forwards to the private API. The API retains exactly one trusted proxy hop and the existing CORS allowlist and rate-limit budgets. Do not add a CDN/proxy in front without reviewing that trust boundary.

## Contabo deployment

Use [CONTABO_MIGRATION.md](CONTABO_MIGRATION.md) for the first cutover. The deployment script runs **on the intended Contabo server**, from a checkout of the reviewed commit:

```bash
bash deploy/contabo/deploy.sh
```

Create `deploy/contabo/compose.env` from its example first. It contains the API domain, image tag, runtime-env file location, optional `GIT_SHA`, and bundled Postgres settings. Create the server-only `runtime.env` from `runtime.env.example`, restrict it to mode 600 and populate credentials through the server's secure provisioning path. The script validates Compose without printing its expanded configuration, builds the image, applies `lib/db/migrations`, and waits for healthy API/worker containers.

Mandatory trusted variables:

```text
DATABASE_URL
PLAN_SIGNING_SECRET
SECRET_ENCRYPTION_KEY
CORS_ALLOWED_ORIGINS
PUBLIC_ORIGIN
```

If this server already has Postgres, keep that existing `DATABASE_URL`. For a new Compose database, point `DATABASE_URL` at the bundled `db` service and set a strong `POSTGRES_PASSWORD` in `compose.env`.

Preserve the original encryption/signing material. Replacing these values can invalidate stored provider credentials and approvals. Add only the backend AI/research/Sentry keys needed by enabled features. Never put these in `VITE_*`.

Compose sets `NODE_ENV=production`, `PORT=8080` and `REPOFINISHER_WORKER_MODE=persistent`. Operational worker controls are `REPOFINISHER_WORKER_CONCURRENCY=2` and `REPOFINISHER_WORKER_POLL_MS=3000`.

## Runtime verification

```bash
docker compose --env-file deploy/contabo/compose.env -f deploy/contabo/compose.yml ps
curl --fail http://127.0.0.1:8080/api/healthz
```

Confirm `/api/healthz` includes the reviewed git `commit`. The API port is bound to server loopback only. Check the public HTTPS seam separately:

```bash
API_URL=https://api.portfolio.donmatthews.live FRONTEND_URL=https://portfolio.donmatthews.live CI_STRICT_SMOKE=1 node scripts/smoke-check.mjs
```

Verify an authenticated Settings save/reload and one bounded completion-session cycle using the user's normal session. API health alone does not validate Postgres access or stored credential decryption.

The worker publishes its health file only after successfully reading the Postgres queue. Its heartbeat stays fresh during long jobs and expires after polling failures. Inspect `persistent_worker_*` events and confirm no restart loop. Existing `worker_token`, `lease_expires_at` and heartbeat claims remain responsible for preventing duplicate repository writes.

## Vercel frontend

`vercel.json` builds `artifacts/repo-finisher/dist/public`. It also proxies `/api/*` to `https://api.portfolio.donmatthews.live/api/*`, so first-party auth and the GitHub OAuth start/callback routes work on the canonical frontend origin; without that route the SPA catch-all answers them with its 404 page. Production `VITE_API_BASE_URL` should be `https://api.portfolio.donmatthews.live`, and the API's `PUBLIC_ORIGIN` must stay `https://portfolio.donmatthews.live` (the registered GitHub callback base and the page the browser returns to). The source ignores retired platform URLs left in old build variables; both generated API calls and direct valuation requests share this resolver.

Deploy the frontend after the Contabo API is healthy through the public domain. Verify root/SPA routes, browser API requests, first-party auth, GitHub OAuth callback and Settings save/reload. Keep preview protection and existing secret boundaries intact.

## DNS and TLS

`portfolio.donmatthews.live` stays on Vercel. Replace the API hostname's retired CNAME with an A record pointing to the Contabo server; add AAAA only when working IPv6 is configured. Ports 80 and 443 must reach Caddy for automatic certificate issuance/renewal. Keep the database and worker private. Permit SSH only through the approved administration path.

`repofinisher.donmatthews.live` is a legacy hostname. It currently fails TLS and returns Vercel `DEPLOYMENT_NOT_FOUND`. Redirect or retire it; do not treat it as canonical.

## Postgres migrations

Canonical migrations live in `lib/db/migrations` and are applied by `node lib/db/migrate.mjs`. Applied filenames are recorded in `schema_migrations`.

`supabase/migrations` is historical. Do not run `supabase db push` or repair the old Supabase migration history as part of the current runtime.

If production Postgres was created from a dump and `schema_migrations` is empty, inspect the live schema before applying files. Most migrations are written with `IF NOT EXISTS`, but review first. The previous Supabase remote-history discrepancy is obsolete after the Postgres cutover.

Manual apply:

```bash
DATABASE_URL='postgres://…' node lib/db/migrate.mjs
```

## Rollback

Use the previous reviewed image tag and matching runtime configuration on Contabo, then rerun the health and worker checks. Frontend rollback uses a compatible Vercel deployment that still targets the canonical API. Prefer forward database recovery. Railway and Cloud Run are retired and are not rollback targets.
