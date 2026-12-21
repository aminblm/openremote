# 0003 — Same-origin web SPA on the bearer API

## Status

Accepted. Supersedes in part [0002](0002-self-hostable-spec-first.md) (API-only product surface); auth contract and verification screens are superseded in part by [0005](0005-email-otp-signup-login.md).

## Context

v1 shipped only the REST API and the `/docs` page. Wave 1 adds a full web frontend covering every API capability (public discovery, authentication, account, saved jobs, company console, admin) and wave 2 adds five product concepts (company directory, job feed, featured jobs, applications with candidate profiles, and employer analytics).

The choices were:

1. Keep the API-only surface and let others build clients.
2. Serve a server-rendered UI from Express.
3. Ship a single-page application in the repo, built separately and served same-origin by the existing server.

A separate origin would force CORS configuration, a second deployable, and a second set of auth/cookie decisions. Server rendering would blur the API-first boundary and duplicate validation. A same-origin SPA keeps the bearer API as the single contract and the Express server as the single deployment artifact.

## Decision

- The web frontend lives in `web/` as its own npm package (own `package.json` and lockfile): React + TypeScript + Vite, React Router, TanStack Query, Tailwind CSS v4, a local Radix-primitive component kit, `lucide-react`, `clsx`, `tailwind-merge`. No CDN assets, form library, validation library, state library, or chart library; analytics charts are hand-rolled SVG.
- The SPA talks only to the existing `/v1` bearer contract, same-origin. The access token is held in memory and the refresh token in `localStorage` (`openremote.refresh_token`), with a single-flight refresh on 401, refresh on boot, cross-tab sync via the `storage` event, and relative-only `returnTo` paths. There is no cookie-based web auth flow.
- Express serves the built SPA from `WEB_DIST` (default `web/dist`) with history fallback for GET navigations outside `/v1`, `/docs`, and `/healthz`, and for real static asset files. When the build is absent, the server behaves exactly as the v1 API-only server.
- `APP_URL` (default `http://localhost:3000`) supplies the public origin for password reset links in mail (`/reset-password?token=…`) and for RSS channel/item links. OTP emails contain no links. The `/reset-password` page returns `Referrer-Policy: no-referrer`.
- Wave 1 contract additions driven by the web UI: `GET /v1/me/companies` and `GET /v1/admin/users`; the OTP signup/sign-in endpoints are recorded in [0005](0005-email-otp-signup-login.md).
- Wave 2 concepts are additive endpoints on the same bearer contract (directory, RSS feed, featured Jobs, applications and Candidate profiles, first-party analytics). No separate web backend, BFF, or CORS layer is introduced.
- The Dockerfile builds `web/` in a dedicated stage and copies `web/dist` to `/app/web/dist` in the runtime image.
- Tests keep two seams: the existing backend HTTP seam (real PostgreSQL-compatible database, OpenAPI response validation, injected clock and mailer) and a new web page seam (Vitest + Testing Library + MSW against rendered routes). No browser automation (Playwright) is added.

## Consequences

- One origin, one deployable, no CORS surface. `npm run build:web` is optional for API-only users; without `web/dist` the server remains API-only.
- Refresh tokens are readable by JavaScript in the browser; XSS becomes a session-theft risk, mitigated by React escaping, no `dangerouslySetInnerHTML`, and no third-party scripts or CDNs. A future move to httpOnly cookies would be a new ADR.
- The web client duplicates no domain rules: validation and authorization stay on the server, and the UI surfaces problem details from the contract.
- Contract additions are first-class in `openapi.yaml` and validated by backend HTTP tests, so the web client and API consumers share one source of truth.
- Web page tests require MSW handlers for every request a rendered route makes; they test user-visible flows, not component internals.
