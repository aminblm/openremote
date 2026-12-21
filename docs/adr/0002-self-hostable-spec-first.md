# 0002 — Self-hostable, spec-first, API-only with pluggable mail

## Status

Superseded in part by [0003](0003-same-origin-spa-web-frontend.md) (the API-only product surface) and [0005](0005-email-otp-signup-login.md) (non-blocking email verification); the self-hostable, spec-first, injected-side-effect decisions remain in force.

## Context

"Open source API for remote jobs" admits three readings: a central public service, a library, or a self-hostable server. We chose a self-hostable server with an API-only surface and an OpenAPI contract written before the implementation. Flows that usually assume a mail provider (verification, password reset) and flows that usually assume a frontend (diagram of testing) need explicit positions.

## Decision

- The deliverable is a self-hostable server (Docker + PostgreSQL), designed so a flagship public instance is possible later. No federation or cross-instance sync.
- The API is the only product surface in v1. `openapi.yaml` is the checked-in contract; responses are validated against it in tests.
- Storage is PostgreSQL, including full-text search.
- Out-of-band side effects are injected at the composition root: a mail transport (in-memory/console in development, SMTP via environment configuration in production) and a clock. This keeps them swappable and makes expiry and rate-limit windows testable deterministically.
- Authentication uses opaque bearer session tokens with refresh plus per-user API tokens; social OAuth is deferred.

## Consequences

- Tests exercise the real HTTP server against a real PostgreSQL database; there is one behavioral seam.
- Email verification is non-blocking (accounts are usable immediately) and alerts are deferred. (Superseded for signup and login by [0005](0005-email-otp-signup-login.md): email OTP verification is mandatory before a new account or session is issued; password reset stays non-blocking.)
- Search is good enough for v1 via PostgreSQL full-text search; a dedicated search engine can be introduced behind the same API later without contract changes.
