# 07: Saved jobs

**What to build:** Authenticated `GET /v1/me/saved-jobs`, `PUT /v1/me/saved-jobs/{jobId}`, and `DELETE /v1/me/saved-jobs/{jobId}`. Saving is idempotent; saving a nonexistent, draft, or hidden Job fails; unsaving is idempotent; unauthenticated access is 401.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Save → list → unsave works over HTTP; saving twice does not duplicate.
- [ ] Listing returns Job details; deleted Company's Jobs disappear from lists.
- [ ] Unauthenticated access returns 401; nonexistent job returns 404.
