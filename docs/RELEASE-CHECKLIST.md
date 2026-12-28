# RepoFinisher Release Checklist

## Source and CI

- [ ] Intended commit/branch identified.
- [ ] `pnpm install --frozen-lockfile` succeeds.
- [ ] Tests pass.
- [ ] Typecheck/build pass.
- [ ] Documentation consistency check passes.
- [ ] No secrets were committed.

## Postgres

- [ ] Required migrations in `lib/db/migrations` are applied.
- [ ] `schema_migrations` matches the repository files.
- [ ] First-party auth tables and encrypted credential columns are present.
- [ ] GitHub OAuth callback is configured on the Contabo API when auth changes depend on it.
- [ ] `DATABASE_URL` and trusted signing/encryption keys are available to Contabo.

## Vercel frontend

- [ ] Deployment builds from the intended commit.
- [ ] Root page loads.
- [ ] SPA routes work.
- [ ] Browser bundle uses the canonical Contabo API; no active requests target retired hosts.
- [ ] Canonical frontend domain resolves to Vercel.

## Contabo API

- [ ] `repofinisher-api` builds from the intended commit.
- [ ] Service remains running.
- [ ] Compose API and worker health checks pass.
- [ ] `GET /api/healthz` returns success and the expected `commit`.
- [ ] CORS permits the intended Vercel origin.
- [ ] Trusted Postgres/signing/encryption variables are configured.
- [ ] Authenticated API request succeeds.

## Contabo worker

- [ ] `repofinisher-worker` builds from the intended commit.
- [ ] Start command is `node artifacts/api-server/dist/persistent-worker.mjs`.
- [ ] Service remains running without a restart loop.
- [ ] Trusted Postgres/signing/encryption variables are configured.
- [ ] Active durable session can be claimed.
- [ ] Lease/heartbeat state prevents duplicate work.
- [ ] Worker restart does not duplicate completed branch writes.

## Domains

- [ ] `portfolio.donmatthews.live` points to Vercel.
- [ ] `api.portfolio.donmatthews.live` points to Contabo.
- [ ] TLS is valid on both.
- [ ] No canonical hostname still routes to retired Google infrastructure.
- [ ] Legacy `repofinisher.donmatthews.live` is redirected or retired.

## User-flow verification

- [ ] Sign in succeeds.
- [ ] GitHub OAuth succeeds.
- [ ] GitHub connection persists.
- [ ] Repository list/analysis succeeds.
- [ ] Settings save/reload works.
- [ ] At least one bounded completion session progresses through the Contabo worker when worker-affecting changes are released.

## Release state wording

Report these separately:

- merged;
- deployed;
- runtime verified;
- domain verified;
- authenticated user-flow verified.

Do not collapse them into a single “done” claim.
