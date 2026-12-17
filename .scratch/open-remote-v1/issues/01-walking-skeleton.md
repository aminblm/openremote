# 01: Walking skeleton: spec-first server with an empty job listing

**What to build:** A bootable TypeScript/Node server backed by PostgreSQL with migrations, the checked-in `openapi.yaml` served at `/v1/openapi.json`, docs at `/docs`, RFC 9457 `application/problem+json` errors, and an HTTP-seam test harness (real Postgres, OpenAPI response validation, injectable clock and mailer). `GET /v1/jobs` returns a schema-valid empty page.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Server starts against PostgreSQL; migrations create the schema.
- [ ] `GET /v1/jobs` returns `{data: [], pagination: {total: 0, limit: 20, offset: 0}}` validated against `openapi.yaml`.
- [ ] Unknown routes return a `problem+json` 404.
- [ ] `/v1/openapi.json` serves the contract; `/docs` renders when enabled.
- [ ] Dockerfile and docker-compose (app + postgres) exist; CLI runs migrations.
- [ ] Test harness boots the app against embedded/external real Postgres and validates responses against the spec.
