# RepoFinisher Project State

**Snapshot date:** 2026-12-28 (UTC).

## Authorized production architecture

- Vercel: React/Vite frontend at `https://portfolio.donmatthews.live`.
- Contabo: persistent Express API at `https://api.portfolio.donmatthews.live`.
- Contabo: separate persistent completion worker with the Postgres lease/heartbeat contract.
- Postgres: first-party auth, durable sessions, encrypted credentials.
- GitHub + GitHub Actions: source, draft PRs and CI.

The user explicitly shut down Railway and directed the API/worker to Contabo. Contabo matches the existing persistent worker model. Railway, Cloud Run, Netlify, Render, and the former Supabase runtime are retired; do not reconnect or deploy to them.

## Verified observations

- `https://portfolio.donmatthews.live` is served by Vercel. The live HTML still advertises `vercel-frontend-railway-api` and was last modified 2026-12-21, so the frontend deploy is behind `main`.
- `https://api.portfolio.donmatthews.live/api/healthz` returns HTTP 200 via Caddy with `{"status":"ok",...}` and no commit field on the currently deployed API.
- Vercel proxies `/api/healthz` on the canonical frontend to the Contabo API.
- `https://repofinisher.donmatthews.live` fails TLS (expired certificate) and, with verification skipped, returns Vercel `DEPLOYMENT_NOT_FOUND`. GitHub issue #80 remains a DNS/hosting cleanup item.
- GitHub Actions has not executed CI on `main` since 2026-10-28. The 2026-12-08 Production smoke dispatch is still `queued`, which indicates runner/billing/approval blockage rather than a YAML syntax error.
- The temporary workflow `t158246` remains listed as active even though `.github/workflows/tmp-158246.yml` is gone from the repository.
- Canonical schema is `lib/db/migrations`. A fresh local Postgres applied all 37 files after the Vault RPC landmine in `20260828222500_move_ai_byok_to_vault.sql` was removed. The old Supabase remote-history discrepancy does not apply to the current Postgres runtime.

## Migration implementation

`deploy/contabo/compose.yml` defines Postgres, migrate, Caddy, API and worker services using `Dockerfile.apiserver`. The worker entrypoint is `persistent-worker.ts`, and production queues sessions with `REPOFINISHER_WORKER_MODE=persistent`.

Frontend callers share the canonical API resolver. Retired build-variable destinations are rejected. Deployment, smoke checks and operating instructions target Vercel + Contabo + Postgres.

## Remaining release requirements

- Restore GitHub Actions runner capacity so CI and Production smoke can leave the queued state.
- Disable or delete the leftover GitHub Actions workflow records for removed files, including `t158246`.
- Point Contabo `runtime.env` at `DATABASE_URL` and first-party GitHub OAuth variables; do not keep Supabase keys as the runtime contract.
- Apply `lib/db/migrations` against the production Postgres database and confirm `schema_migrations`.
- Rebuild/restart the Contabo API and worker from the reviewed commit and confirm `/api/healthz` reports that commit.
- Redeploy the Vercel frontend from the same commit.
- Redirect or retire `repofinisher.donmatthews.live` and update the GitHub repository homepage, which still points at that stale host.
- Verify authenticated settings, repository analysis and a bounded worker cycle.

The migration configuration being present or CI passing does not establish that the Contabo runtime is deployed. Record deployment and authenticated-flow evidence before declaring the cutover complete.
