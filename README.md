# RepoFinisher

RepoFinisher is a repository-completion operating system. It inspects incomplete or partially working repositories, infers intended product behavior from evidence, measures completion and production readiness, creates approval-bound implementation plans, executes approved changes on isolated branches, validates the result, performs bounded repair, rescoring, and operational learning, and can continue iterating until explicit completion targets are reached or a safe stop condition applies.

## Canonical production architecture

The authorized production architecture is below. Runtime and authenticated-flow checks are still required after each production-impacting change:

- **Frontend:** `artifacts/repo-finisher` (React/Vite) on **Vercel**.
- **API/control plane:** `artifacts/api-server` (Express) on **Contabo** as `repofinisher-api`.
- **Long-running completion worker:** the same API/worker codebase on **Contabo** as `repofinisher-worker`, using the persistent `persistent-worker.mjs` entrypoint.
- **Authentication and database:** first-party `/api/auth/*` plus self-hosted **Postgres**.
- **Durable execution state:** **Postgres** (`repo_completion_sessions`, worker leases).
- **User AI credentials:** sealed with `SECRET_ENCRYPTION_KEY` and stored in Postgres.
- **Source control and CI:** **GitHub + GitHub Actions**.
- **Observability:** Sentry when configured, plus Vercel and Contabo runtime/build logs.

Canonical frontend:

`https://portfolio.donmatthews.live`

Contabo API hostname:

`https://api.portfolio.donmatthews.live`

Canonical API hostname:

`https://api.portfolio.donmatthews.live`

Railway is shut down and is not an approved runtime. Cloud Run is retired infrastructure. Files and notes that reference it are migration history only and must not be treated as current production architecture.

## Runtime flow

1. The browser loads the Vite SPA from Vercel.
2. The SPA signs in through first-party `/api/auth/*` on the Contabo API.
3. The SPA calls the Contabo API with the API-issued bearer token.
4. The Contabo API reads/writes durable state in Postgres and performs trusted server-side operations.
5. Finish-until-target work is persisted as an active completion session in Postgres.
6. The Contabo worker polls durable session state, claims work using the existing lease/heartbeat contract, executes bounded work, and releases the lease.
7. GitHub remains the source of truth for repository state, branches, draft PRs, CI evidence, and commit history.

## Core capabilities

RepoFinisher includes or is designed to include:

- full-portfolio repository discovery and prioritization;
- completion and production-readiness scoring;
- business grading: stage, letter grade, weighted dimensions, and an evidence ceiling;
- demand indexing with named drivers and explicit evidence gaps;
- fair-market valuation: present range, labeled potential scenario, and value unlocked by finishing;
- finality contracts and per-gap builder-AI prompts for Codex, Claude Code, and Gemini CLI;
- a ranked improvement plan (12–24 items per repository) with acceptance criteria;
- confidence-adjusted valuation and opportunity analysis;
- source-backed competitor/pricing/feature research;
- evidence-driven multi-stage reasoning;
- explicit plan approval and base-SHA binding;
- isolated branches and draft pull requests;
- CI/runtime verification;
- bounded self-healing repair;
- iterative finish-until-target sessions;
- operational learning based on measured outcomes;
- external coding-agent handoffs.

## Repository layout

```text
artifacts/
  api-server/             Express API + Contabo worker entrypoints
  repo-finisher/          React/Vite frontend deployed on Vercel
  repo-finisher-mobile/   Mobile artifact
  mockup-sandbox/         Non-production sandbox
lib/                      Shared repository intelligence and API packages
lib/db/migrations/        Canonical forward-only Postgres migrations
supabase/migrations/      Historical Supabase migrations retained for audit
docs/                     Architecture, operations, state, policy, runbooks
.github/workflows/        CI and production verification
Dockerfile.apiserver      Contabo API/worker image
vercel.json               Vercel frontend build/routing configuration
```

## Development

Requirements:

- Node.js 20+
- pnpm `9.15.9`
- Postgres plus `DATABASE_URL` for authenticated/server-side features

Install and validate:

```bash
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

Apply the canonical schema to a local database:

```bash
DATABASE_URL=postgres://repofinisher:repofinisher@127.0.0.1:5432/repofinisher node lib/db/migrate.mjs
```

Run the frontend:

```bash
pnpm --filter @workspace/repo-finisher dev
```

Run the API:

```bash
PORT=5000 pnpm --filter @workspace/api-server dev
```

## Environment and secrets

Use [`.env.example`](.env.example) as the canonical variable inventory.

Security rules:

1. `VITE_*` values are browser-visible. Never put database URLs, provider secrets, GitHub tokens, signing secrets, encryption keys, or private keys in them.
2. Vercel frontend configuration requires the API base URL or the source fallback.
3. Contabo API and worker services require `DATABASE_URL` and the trusted signing/encryption keys.
4. `PLAN_SIGNING_SECRET` and `SECRET_ENCRYPTION_KEY` are backend-only.
5. GitHub OAuth Client ID/Secret belong in Contabo `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET`, not in browser-facing Vercel variables.
6. User AI BYOK credentials must remain behind the trusted backend encryption boundary.

## CI and production release

A merge is not equivalent to a production release.

For production-impacting work verify separately:

- GitHub CI is green;
- the Vercel frontend deployment is healthy;
- the Contabo API deployment is healthy;
- `/api/healthz` succeeds on the Contabo API and reports the expected `commit`;
- the Contabo worker is running without crash/restart loops;
- required Postgres migrations in `lib/db/migrations` are present;
- canonical DNS points at the intended Vercel/Contabo targets;
- authenticated user flows work end to end.

See [`docs/CONTABO_MIGRATION.md`](docs/CONTABO_MIGRATION.md) and [`docs/RELEASE-CHECKLIST.md`](docs/RELEASE-CHECKLIST.md).

## Documentation

Start with [`docs/README.md`](docs/README.md).

Important files:

- [`AGENTS.md`](AGENTS.md)
- [`SECURITY.md`](SECURITY.md)
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- [`docs/REPO_BUSINESS_INTELLIGENCE.md`](docs/REPO_BUSINESS_INTELLIGENCE.md)
- [`docs/OPERATIONS.md`](docs/OPERATIONS.md)
- [`docs/PROJECT_STATE.md`](docs/PROJECT_STATE.md)
- [`docs/CONTABO_MIGRATION.md`](docs/CONTABO_MIGRATION.md)
- [`docs/DEFINITION_OF_DONE.md`](docs/DEFINITION_OF_DONE.md)
- [`docs/RELEASE-CHECKLIST.md`](docs/RELEASE-CHECKLIST.md)
- [`docs/INCIDENT_RESPONSE.md`](docs/INCIDENT_RESPONSE.md)
- [`docs/DECISIONS.md`](docs/DECISIONS.md)

`docs/CLOUD_RUN_MIGRATION.md` is retained only as historical migration context.
