# 10: Rate limiting and abuse throttling

**What to build:** Fixed-window rate limits: per-IP on public reads and auth endpoints, per-user on writes (job posting, reporting, saved jobs, company management). Exceeding returns `429` `problem+json` with `Retry-After`; limits configurable via env with sane defaults and disabled/adjusted for tests; windows use the injected clock.

**Blocked by:** 06

**Status:** ready-for-agent

- [ ] Exceeding a bucket's limit returns 429 with `Retry-After`; advancing the clock into the next window allows requests again.
- [ ] Public/auth buckets are keyed per IP and writes per user (one user's limit does not block another).
- [ ] Limits and enablement are configurable via environment.
