# open-remote

An open-source, self-hostable, API-first job board for **remote jobs**. Companies publish remote-eligible Jobs through a documented REST API; job seekers search, inspect and save them; Admins moderate Reports. Applying happens on the employer's side via each Job's Apply target — open-remote is **discovery only**.

- **Contract:** [`openapi.yaml`](./openapi.yaml) (OpenAPI 3.1, spec-first; responses are validated against it in tests)
- **Docs UI:** `/docs` (toggle with `DOCS_ENABLED=false`), contract served at `/v1/openapi.json`
- **Domain language:** [`GLOSSARY.md`](./GLOSSARY.md)
- **Spec:** [`docs/specs/v1.md`](./docs/specs/v1.md) · **Decisions:** [`docs/adr/`](./docs/adr)
- **License:** MIT

## Quick start (Docker)

```bash
docker compose up --build
```

The API is now on `http://localhost:3000` (Postgres is included; migrations run on start).

Create the first Admin: sign up, then either set `ADMIN_EMAIL=you@example.com` in the app environment, or run the CLI:

```bash
docker compose exec app node dist/cli.js grant-admin you@example.com
```

## Running without Docker

Requires Node.js 20+ and PostgreSQL 14+ (full-text search and generated columns are used).

```bash
npm install
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/open_remote
npm run migrate
npm run dev            # run src/ directly with tsx (no build step)
```

For a production-style run, compile first:

```bash
npm run build
DATABASE_URL=postgres://postgres:postgres@localhost:5432/open_remote npm start
```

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

## Configuration

All configuration is via environment variables.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `postgres://postgres:postgres@localhost:5432/open_remote` | PostgreSQL connection string |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | Listen address |
| `MIGRATE_ON_START` | `true` | Run pending migrations when the server boots |
| `ADMIN_EMAIL` | — | Promote this existing User to Admin on startup |
| `DOCS_ENABLED` | `true` | Serve the `/docs` page |
| `ACCESS_TOKEN_TTL_SECONDS` | `900` | Access token lifetime |
| `REFRESH_TOKEN_TTL_SECONDS` | `2592000` | Refresh token lifetime (30 days) |
| `VERIFY_TOKEN_TTL_SECONDS` | `86400` | Email verification token lifetime |
| `RESET_TOKEN_TTL_SECONDS` | `3600` | Password reset token lifetime |
| `DEFAULT_JOB_TTL_DAYS` | `30` | Default expiry set when a Job is published |
| `MAIL_TRANSPORT` | `console` | `console`, `memory`, or `smtp` |
| `MAIL_FROM` | `open-remote@localhost` | Sender address |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` | — | SMTP settings when `MAIL_TRANSPORT=smtp` |
| `RATE_LIMIT_ENABLED` | `true` | Toggle fixed-window rate limiting |
| `RATE_LIMIT_PUBLIC_PER_MINUTE` | `120` | Per-IP limit on public reads (`/v1/jobs`, `/v1/companies/...`) |
| `RATE_LIMIT_AUTH_PER_MINUTE` | `20` | Per-IP limit on `/v1/auth/*` |
| `RATE_LIMIT_WRITE_PER_MINUTE` | `60` | Per-User limit on authenticated writes |
| `TRUST_PROXY` | `false` | Honour `X-Forwarded-For` (set when behind a reverse proxy) |

## CLI

```bash
npm run cli -- migrate                 # apply pending migrations
npm run cli -- grant-admin <email>     # promote an existing User to Admin
# compiled build: node dist/cli.js <command>
```

## API tour

Base path `/v1`. All IDs are UUIDs; errors are RFC 9457 `application/problem+json`; authenticated endpoints take `Authorization: Bearer <token>` (session token or personal API token).

| Area | Endpoints |
| --- | --- |
| Auth | `POST /v1/auth/register`, `/login`, `/refresh`, `/logout`, `/verify-email`, `/password-reset/request`, `/password-reset/confirm` |
| Me | `GET /v1/me`, `DELETE /v1/me` (password confirmation; anonymizes), `GET/POST /v1/me/api-tokens`, `DELETE /v1/me/api-tokens/{id}` |
| Saved jobs | `GET /v1/me/saved-jobs`, `PUT/DELETE /v1/me/saved-jobs/{jobId}` |
| Companies | `POST /v1/companies`, `GET/PATCH/DELETE /v1/companies/{id}`, `GET /v1/companies/{id}/jobs`, `GET /v1/companies/{id}/manage/jobs` |
| Members | `GET/POST /v1/companies/{id}/members`, `DELETE /v1/companies/{id}/members/me`, `DELETE /v1/companies/{id}/members/{userId}`, `POST /v1/companies/{id}/transfer-ownership` |
| Jobs | `GET /v1/jobs` (search/filter/sort/paginate), `GET /v1/jobs/{id}`, `POST /v1/companies/{id}/jobs`, `PATCH /v1/jobs/{id}`, `POST /v1/jobs/{id}/publish`, `POST /v1/jobs/{id}/close` |
| Reports | `POST /v1/jobs/{id}/reports` |
| Admin | `GET /v1/admin/reports`, `PATCH /v1/admin/reports/{id}`, `POST /v1/admin/jobs/{id}/hide`, `/restore`, `POST /v1/admin/users/{id}/suspend`, `/unsuspend` |

### Jobs at a glance

- Required to create: `title`, `description`, `remote_type` (`fully_remote` | `hybrid` — onsite is rejected), `employment_type` (`full_time` | `part_time` | `contract`), and at least one apply target (`apply_url` or `apply_email`).
- Optional: `location_restriction` (defaults to `worldwide`), `salary` (`min`/`max`, 3-letter `currency`, `period` `year`|`month`|`hour`), `seniority`, `tags` (normalized lowercase, deduplicated).
- `status` on create: `draft` (default) or `published`. Publishing defaults `expires_at` to now + 30 days. Effective `status` is `draft | published | expired | closed | hidden`; expired and closed Jobs leave default discovery but remain readable by ID, hidden Jobs are not publicly readable.
- Discovery: `q` (full-text over title/description/tags), `remote_type`, `employment_type`, `tags` (comma-separated or repeated, AND), `min_salary`, `location_restriction`, `sort=newest|relevance` (`relevance` requires `q`), `limit` (1–100, default 20), `offset`.

## Testing

```bash
npm test
```

Tests drive the real HTTP API over a PostgreSQL wire-protocol connection and validate every JSON response against `openapi.yaml`. By default they launch an embedded PGlite (PostgreSQL compiled to WebAssembly) exposed through `@electric-sql/pglite-socket`, so no Docker or native PostgreSQL install is required. To use an existing PostgreSQL instead, set `TEST_DATABASE_URL` to a disposable database. Test files run sequentially and truncate all tables before each test.

## Project layout

```
openapi.yaml            API contract (served at /v1/openapi.json)
migrations/             SQL migrations
src/                    Express server, routes, auth, jobs, validation, rate limiting
scripts/dev-db.ts       Local PGlite database (Postgres wire protocol) for development
test/                   HTTP-seam tests + harness
docs/                   Spec and ADRs
.scratch/               Ticket breakdown for v1
```
