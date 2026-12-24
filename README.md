# openremote

> Remote jobs from companies that hire remotely: an open-source, self-hostable job board with a documented REST API and a web app.

[![CI](https://github.com/aminblm/openremote/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aminblm/openremote/actions/workflows/ci.yml)
[![Featured on LaunchIt](https://launchit.fast/img/launching.svg)](https://launchit.fast)
[![Featured on Twelve Tools](https://twelve.tools/badge2-dark.svg)](https://twelve.tools)
[![Featured on SaaSCity](https://saascity.io/badges/featured-dark.svg)](https://saascity.io)
[![Openremote - remote jobs from companies that hire remotely | Product Hunt](https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1376874&theme=dark&t=1797959486329)](https://www.producthunt.com/products/openremote)
[![Featured on IndieTool](https://www.indietool.io/badge.svg)](https://www.indietool.io)
[![Fazier badge](https://fazier.com/api/v1//public/badges/launch_badges.svg?badge_type=featured&theme=dark)](https://fazier.com/launches/openremote.boulouma.com)
[![Listed on Turbo0](https://img.turbo0.com/badge-listed-light.svg)](https://turbo0.com/item/openremote)
[![Openremote on PeerPush](https://peerpush.com/p/openremote/badge.png)](https://peerpush.com/p/openremote)
[![openremote - Featured on Smol Launch](https://smollaunch.com/badges/featured.svg)](https://smollaunch.com)
[![Launched on StartupBase](https://statics.startupbase.io/site/badges/launched-on-sb.svg)](https://startupbase.io/products/openremote)
[![OpenHunts Club Member](https://cdn.openhunts.com/badges/club.webp)](https://openhunts.com)
[![Featured on TinyShelf](https://www.tinyshelf.co/badge/tinyshelf-badge-dark-f4d1216a.svg)](https://www.tinyshelf.co/?ref=openremote.boulouma.com)
[![openremote - Featured on Startup Fame](https://startupfa.me/badges/featured-badge-small.webp)](https://startupfa.me/s/openremote?utm_source=openremote.boulouma.com)

An open-source, self-hostable job board for **remote jobs**: a documented REST API plus a same-origin web app. Companies publish remote-eligible Jobs, manage members and applicants, and read first-party analytics; job seekers search and filter Jobs, save them, keep a Candidate profile, and apply either on openremote or through each Job's external Apply target; Admins moderate Reports and Users.

- **Contract:** [`openapi.yaml`](./openapi.yaml) (OpenAPI 3.1, spec-first; responses are validated against it in tests)
- **Web app:** `web/` (React + TypeScript + Vite SPA, served by the API from `WEB_DIST`)
- **Docs UI:** `/docs` (toggle with `DOCS_ENABLED=false`), contract served at `/v1/openapi.json`
- **Domain language:** [`GLOSSARY.md`](./GLOSSARY.md)
- **Specs:** [`docs/specs/v2.md`](./docs/specs/v2.md) (current) · [`docs/specs/v1.md`](./docs/specs/v1.md) (historical baseline)
- **Decisions:** [`docs/adr/`](./docs/adr) (see ADR 0003 for the web app, ADR 0004 for applications and Candidate profiles, ADR 0005 for mandatory email OTP on signup and login)
- **License:** MIT

## Product data

| Field | Value |
| --- | --- |
| Product | openremote |
| Website | https://openremote.boulouma.com |
| Repository | https://github.com/aminblm/openremote |
| API base | https://openremote.boulouma.com/v1 |
| API docs | https://openremote.boulouma.com/docs |
| Contract | [`openapi.yaml`](./openapi.yaml) |
| RSS feed | https://openremote.boulouma.com/v1/jobs/feed |
| License | MIT |
| Pricing | Free (open source, self-hostable) |
| Categories | Remote jobs · Job board · Hiring · Applicant tracking · Developer tools · Open source |
| Stack | Node.js · Express · TypeScript · PostgreSQL · React · Vite · Tailwind CSS |
| Launch pages | [Product Hunt](https://www.producthunt.com/products/openremote) · [Launch Llama](https://tools.launchllama.co/products/remote-jobs) |

## What is openremote?

openremote is a free, open-source, self-hostable **remote job board**. Companies publish remote-eligible jobs (fully remote or hybrid) with salary, location restrictions and tags; job seekers search and filter them, save jobs, keep a Candidate profile and apply in-platform. It is built as a documented REST API (OpenAPI 3.1) with a same-origin React web app, so it works as a hosted job board or as the backend for your own client.

**Who it is for:** remote-first companies that are hiring, and developers building job boards, applicant tracking or remote-work products who want a ready API instead of a closed SaaS.

### Features

- Remote-only job discovery: full-text search, filters (remote type, employment type, tags, minimum salary, location restriction), and relevance or newest sorting
- RSS 2.0 job feed
- Company directory, company console, memberships and ownership transfer
- Applications with Candidate profiles and statuses (submitted, withdrawn, rejected, hired)
- Saved jobs, job reports, and Admin moderation
- First-party, cookie-free analytics (views, apply clicks, applications)
- Email OTP signup/sign-in, access and refresh tokens, personal API tokens
- Admin-only `POST /v1/populate` importer for upstream feeds (Remotive, Lever, Greenhouse, Ashby, Himalayas, RemoteOK, Jobicy, Arbeitnow, Working Nomads, WeWorkRemotely, Workable)
- Self-hosting with Docker Compose or plain Node.js + PostgreSQL

### FAQ

**Is openremote free?** Yes. It is MIT-licensed and free to use, self-host and modify.

**Can I self-host openremote?** Yes. Run `docker compose up --build`, or use Node.js 20+ with PostgreSQL 14+.

**Does openremote have an API?** Yes, a documented REST API under `/v1`; the OpenAPI contract is served at `/v1/openapi.json`.

**What makes it different from other job boards?** It is remote-only by design (onsite jobs are rejected), open source, and exposes the same data through an API and a web app you can run yourself.

**How do I post a job?** Create a Company, then publish a Job from the company console or the API.

### Keywords

remote jobs, remote work, work from home, job board, hiring, recruiting, applicant tracking, job search API, OpenAPI, REST API, self-hosted, open source job board, React job board, TypeScript, PostgreSQL, Express, Docker

## Quick start (Docker)

```bash
docker compose up --build
```

The API and web app are now on `http://localhost:3000` (Postgres is included; migrations run on start). The Docker image builds `web/` and serves the SPA from `/app/web/dist`.

Create the first Admin: sign up, then either set `ADMIN_EMAIL=you@example.com` in the app environment, or run the CLI:

```bash
docker compose exec app node dist/cli.js grant-admin you@example.com
```

## Running without Docker

Requires Node.js 20+ and PostgreSQL 14+ (full-text search and generated columns are used).

```bash
npm install
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/openremote
npm run migrate
npm run dev            # run src/ directly with tsx (no build step)
```

For a production-style run, compile the server and build the web app, then start:

```bash
npm run build
npm run build:web
DATABASE_URL=postgres://postgres:postgres@localhost:5432/openremote npm start
```

Without `web/dist`, `npm start` serves the API only — the SPA is optional.

### Web app development

The web app is its own package in `web/` with its own lockfile:

```bash
npm --prefix web install
npm run dev        # API on http://localhost:3000
npm run dev:web    # Vite dev server on http://localhost:5173 (proxies /v1, /docs, /healthz to :3000)
```

`npm run build:web` writes `web/dist`; the API server then serves the SPA at `http://localhost:3000` with history fallback. See [`web/`](./web) and [ADR 0003](./docs/adr/0003-same-origin-spa-web-frontend.md).

Configuration is read from the process environment. `.env.example` lists every variable, but the server does **not** load `.env` automatically — export the variables in your shell, pass them to Docker, or use your process manager's environment configuration.

### Running locally with PGlite (no PostgreSQL install)

`npm run dev:db` starts a persistent, PostgreSQL-compatible **PGlite** database (PostgreSQL compiled to WebAssembly) exposed over the Postgres wire protocol on port 5432 (`postgres`/`postgres`, database `postgres`). In another terminal:

```bash
export DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres
npm run migrate
npm run dev
```

The database persists under `data/dev-db`; delete that directory to start fresh. Override the port or location with `DEV_DB_PORT` / `DEV_DB_DIR`. PGlite is intended for local development and tests, not production.

Once the server is up, check it with:

```bash
curl http://localhost:3000/healthz          # {"status":"ok"}
curl http://localhost:3000/v1/jobs          # {"data":[],"pagination":{...}}
```

Interactive API docs live at `http://localhost:3000/docs`.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev:db` | Start the persistent PGlite dev database (no Docker/PostgreSQL needed) |
| `npm run migrate` | Apply pending SQL migrations |
| `npm run dev` | Run the TypeScript server with `tsx` |
| `npm run build` | Compile `src/` to `dist/` |
| `npm start` | Run the compiled server (`dist/server.js`) |
| `npm test` | Run the HTTP-seam test suite |
| `npm run typecheck` | Type-check without emitting |
| `npm run cli -- <command>` | Run the CLI (`migrate`, `grant-admin <email>`) |
| `npm run dev:web` | Run the Vite dev server for `web/` |
| `npm run build:web` | Type-check and build the SPA into `web/dist` |
| `npm run test:web` | Run the web page tests (Vitest + Testing Library + MSW) |
| `npm run typecheck:web` | Type-check the web package |

## Configuration

All configuration is via environment variables.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `postgres://postgres:postgres@localhost:5432/openremote` | PostgreSQL connection string |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | Listen address |
| `MIGRATE_ON_START` | `true` | Run pending migrations when the server boots |
| `ADMIN_EMAIL` | — | Promote this existing User to Admin on startup |
| `DOCS_ENABLED` | `true` | Serve the `/docs` page |
| `ACCESS_TOKEN_TTL_SECONDS` | `900` | Access token lifetime |
| `REFRESH_TOKEN_TTL_SECONDS` | `2592000` | Refresh token lifetime (30 days) |
| `OTP_TTL_SECONDS` | `600` | Emailed signup and sign-in 6-digit code lifetime |
| `OTP_RESEND_COOLDOWN_SECONDS` | `60` | Per-email and purpose cooldown before another code can be sent |
| `RESET_TOKEN_TTL_SECONDS` | `3600` | Password reset token lifetime |
| `DEFAULT_JOB_TTL_DAYS` | `30` | Default expiry set when a Job is published |
| `APP_URL` | `http://localhost:3000` | Public origin for mail links and RSS feed links (trailing slash stripped) |
| `POPULATE_SOURCE_URLS` | Remotive software-dev API | Comma-separated Admin-only `POST /v1/populate` upstream feeds; each response shape is detected automatically |
| `WEB_DIST` | `web/dist` | Built SPA directory served by the API; if missing the server is API-only |
| `FEATURED_JOB_TTL_DAYS` | `7` | Featured Job window in days (integer ≥ 1) |
| `ANALYTICS_SECRET` | random per boot | Secret for HMAC visitor hashing in analytics; set it to keep hashes stable across restarts |
| `MAIL_TRANSPORT` | `console` | `console`, `memory`, `smtp`, or `resend` |
| `MAIL_FROM` | `openremote@localhost` | Sender address |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` | — | SMTP settings when `MAIL_TRANSPORT=smtp` |
| `RESEND_API_KEY` / `RESEND_API_URL` | — / `https://api.resend.com/emails` | Resend HTTPS API settings when `MAIL_TRANSPORT=resend` (works on hosts that block outbound SMTP) |
| `RATE_LIMIT_ENABLED` | `true` | Toggle fixed-window rate limiting |
| `RATE_LIMIT_PUBLIC_PER_MINUTE` | `120` | Per-IP limit on public reads (`/v1/jobs`, `/v1/companies/...`) |
| `RATE_LIMIT_AUTH_PER_MINUTE` | `20` | Per-IP limit on `/v1/auth/*` |
| `RATE_LIMIT_WRITE_PER_MINUTE` | `60` | Per-User limit on authenticated writes |
| `TRUST_PROXY` | `false` | Honour `X-Forwarded-For` (set when behind a reverse proxy) |

## CLI

```bash
npm run cli -- migrate                 # apply pending migrations
npm run cli -- grant-admin <email>     # promote an existing User to Admin
npm run cli -- populate                # import jobs from POPULATE_SOURCE_URLS as ADMIN_EMAIL
# compiled build: node dist/cli.js <command>
```

`populate` runs the same import as `POST /v1/populate` without an HTTP token, attributing new Companies to the Admin named by `ADMIN_EMAIL` (that User must already be an active Admin). It prints the summary JSON and exits, so it can be run by an external scheduler such as a Railway cron service (`node dist/cli.js populate`).

## API tour

Base path `/v1`. All IDs are UUIDs; errors are RFC 9457 `application/problem+json`; authenticated endpoints take `Authorization: Bearer <token>` (session token or personal API token).

| Area | Endpoints |
| --- | --- |
| Auth | `POST /v1/auth/register`, `/login`, `/otp/verify`, `/otp/resend`, `/refresh`, `/logout`, `/password-reset/request`, `/password-reset/confirm` |
| Me | `GET /v1/me`, `DELETE /v1/me` (password confirmation; anonymizes, removes Candidate profile and own Applications), `GET /v1/me/companies`, `GET/PUT /v1/me/candidate-profile`, `GET /v1/me/applications`, `GET/POST /v1/me/api-tokens`, `DELETE /v1/me/api-tokens/{id}` |
| Saved jobs | `GET /v1/me/saved-jobs`, `PUT/DELETE /v1/me/saved-jobs/{jobId}` |
| Directory | `GET /v1/companies` (public directory: `q`, `sort=jobs|name`, `limit`, `offset`), `POST /v1/companies`, `GET/PATCH/DELETE /v1/companies/{id}`, `GET /v1/companies/{id}/jobs`, `GET /v1/companies/{id}/manage/jobs`, `GET /v1/companies/{id}/analytics` |
| Members | `GET/POST /v1/companies/{id}/members`, `DELETE /v1/companies/{id}/members/me`, `DELETE /v1/companies/{id}/members/{userId}`, `POST /v1/companies/{id}/transfer-ownership` |
| Jobs | `GET /v1/jobs` (search/filter/sort/paginate), `GET /v1/jobs/feed` (RSS 2.0), `GET /v1/jobs/{id}`, `POST /v1/companies/{id}/jobs`, `PATCH /v1/jobs/{id}`, `POST /v1/jobs/{id}/publish`, `/close`, `/feature`, `/unfeature`, `POST /v1/jobs/{id}/view`, `/apply-click` |
| Applications | `POST /v1/jobs/{id}/applications`, `GET /v1/jobs/{id}/applications`, `GET/PATCH /v1/applications/{id}`, `POST /v1/applications/{id}/withdraw` |
| Reports | `POST /v1/jobs/{id}/reports` |
| Admin | `GET /v1/admin/reports`, `PATCH /v1/admin/reports/{id}`, `POST /v1/admin/jobs/{id}/hide`, `/restore`, `GET /v1/admin/users`, `POST /v1/admin/users/{id}/suspend`, `/unsuspend` |
| Populate | `POST /v1/populate` (admin only; imports the newest remote software engineering listings as published Jobs) |

Auth signup and every new password sign-in return `202 { otp_required, challenge_token, expires_at }` and issue no tokens until the 6-digit code emailed to the address is submitted to `/v1/auth/otp/verify`. Existing sessions, refresh tokens, personal API tokens and password reset links do not require a new code. OTP delivery failures return `503` and resends before the cooldown return `429` with `Retry-After`.

`POST /v1/populate` fetches the newest unseen remote software engineering listings published in the last 30 days from every feed in `POPULATE_SOURCE_URLS` (comma-separated), capped at 50 new Jobs total per call. Each feed's shape is detected automatically: Remotive, Lever, Greenhouse, Ashby, Himalayas, RemoteOK, Jobicy, Arbeitnow, Working Nomads, WeWorkRemotely RSS and Workable responses are supported. It creates missing Companies with the calling Admin as owner, dedupes Companies case-insensitively by name and Jobs by `apply_url` across sources, leaves existing Jobs untouched, and returns `{ fetched, companies_created, jobs_created, skipped }` with `fetched` summed over all sources. Failure to fetch or parse any source returns `503` and writes nothing.

### Jobs at a glance

- Required to create: `title`, `description`, `remote_type` (`fully_remote` | `hybrid` — onsite is rejected), `employment_type` (`full_time` | `part_time` | `contract`), and at least one Apply target: `accepts_applications: true`, `apply_url`, or `apply_email`.
- Optional: `location_restriction` (defaults to `worldwide`), `salary` (`min`/`max`, 3-letter `currency`, `period` `year`|`month`|`hour`), `seniority`, `tags` (normalized lowercase, deduplicated).
- `status` on create: `draft` (default) or `published`. Publishing defaults `expires_at` to now + 30 days. Effective `status` is `draft | published | expired | closed | hidden`; expired and closed Jobs leave default discovery but remain readable by ID, hidden Jobs are not publicly readable.
- Discovery: `q` (full-text over title/description/tags), `remote_type`, `employment_type`, `tags` (comma-separated or repeated, AND), `min_salary`, `location_restriction`, `sort=newest|relevance` (`relevance` requires `q`), `limit` (1–100, default 20), `offset`. Under `sort=newest`, featured live Jobs come first.
- Featured Jobs: a Company may feature one live Job at a time for `FEATURED_JOB_TTL_DAYS`; `featured` is true only while the Job is live and `featured_until` is in the future. `featured_until` is read-only on Job create/update.
- Feed: `GET /v1/jobs/feed` accepts the discovery filters and sort, defaults `limit=50`, and returns RSS 2.0 (`application/rss+xml`, cached for 5 minutes) with `${APP_URL}` links.
- Applications: a Candidate profile (`display_name` required; optional `headline`, `summary`, `skills`, links) is snapshotted into each Application. Statuses are `submitted`, `withdrawn` (applicant), `rejected`, and `hired` (Company members); terminal states are final. One Application per User per Job. Jobs that do not accept applications keep using their external Apply target.
- Analytics: `POST /v1/jobs/{id}/view` and `/apply-click` record cookie-free, deduplicated daily events for live Jobs; `GET /v1/companies/{id}/analytics?days=7|30|90` aggregates views, apply clicks, Applications, and current Saved counts per Company member, excluding hidden Jobs.

## Testing

```bash
npm test          # backend HTTP-seam tests
npm run test:web  # web page tests (Vitest + Testing Library + MSW)
```

Backend tests drive the real HTTP API over a PostgreSQL wire-protocol connection and validate every JSON response against `openapi.yaml`. By default they launch an embedded PGlite (PostgreSQL compiled to WebAssembly) exposed through `@electric-sql/pglite-socket`, so no Docker or native PostgreSQL install is required. To use an existing PostgreSQL instead, set `TEST_DATABASE_URL` to a disposable database. Test files run sequentially and truncate all tables before each test.

Web tests render the real route table in jsdom and intercept every request with MSW; they cover public discovery and Job detail (including beacons and reporting), the company directory, auth flows (including the emailed OTP challenge) and account, Candidate profiles and Applications, the company console (Jobs, members, applicants, analytics), and Admin moderation and user management.

## CI and dependency updates

Every push to `dev`, `main`, or `prod`, pull request targeting `dev` or `main`, and manual run executes three parallel GitHub Actions checks on Node 22:

- `backend` — typecheck, HTTP-seam tests (which validate responses against `openapi.yaml`), and production build
- `web` — typecheck, page tests, and Vite production build
- `docker` — builds the Docker image from the committed lockfiles (no push, no runtime smoke test)

No service containers or repository secrets are required: backend tests use embedded PGlite and web tests use MSW.

Dependabot checks for updates weekly (Mondays) to root npm packages, `web/` npm packages, GitHub Actions, and the Docker base image. Minor and patch updates are grouped per ecosystem; majors arrive separately. Dependabot pull requests are validated by the same checks and merged manually.

Release notes are kept as a single rolling draft GitHub Release updated on every push to `main` by release-drafter. Notes are grouped into Features, Fixes, Dependencies, and Maintenance / Other. The draft title and tag resolve to `vX.Y.Z` from `major`/`minor`/`patch` pull-request labels (default patch), starting at `v1.0.0`; publishing the draft is manual. Branches named `feat/*` and `fix/*` are auto-labeled `feature` and `fix`.

### Branch workflow

- `dev` — integration branch for day-to-day work. Agents work here directly and push completed work to `dev` after checks pass; create short-lived feature branches only for large or risky changes.
- `main` — release-ready branch and GitHub default branch. Promote `dev` to `main` only on explicit request with a fast-forward push: `git push origin dev:main`.
- `prod` — commit considered deployed. Promote `main` to `prod` only on explicit request with a fast-forward push: `git push origin main:prod`. No deployment pipeline is wired up yet; `prod` is only a marker for now.
- Hotfixes made on `main` or `prod` are merged back into `dev`.

`opencode.json` enforces the agent side of this flow: the standard push to `dev` is allowed, the standard push/promotion commands targeting `main` or `prod` ask for approval, and all other push forms — including force pushes and pushes to other branches or remotes — are denied. `AGENTS.md` records the same workflow for agents.

### Branch protection

Create the labels `feature`, `fix`, `major`, `minor`, and `patch` in GitHub (Dependabot creates `dependencies` automatically), then protect `main` and `prod`: require the `backend`, `web`, and `docker` status checks, block force pushes and deletions, and do not require pull requests (promotions are direct fast-forward pushes whose commits already passed CI on `dev`). Leave `dev` unprotected so agents can push to it. Branch protection is a repository setting and is not automated in this repo.

## Project layout

```
openapi.yaml            API contract (served at /v1/openapi.json)
migrations/             SQL migrations
src/                    Express server, routes, auth, jobs, applications, analytics, validation, rate limiting, SPA serving
scripts/dev-db.ts       Local PGlite database (Postgres wire protocol) for development
test/                   HTTP-seam tests + harness
web/                    React + TypeScript + Vite SPA (own package.json and lockfile)
docs/                   Specs and ADRs
.scratch/               Ticket breakdown for v1
```
