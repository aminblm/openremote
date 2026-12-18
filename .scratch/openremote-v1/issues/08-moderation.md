# 08: Reports and admin moderation

**What to build:** Authenticated `POST /v1/jobs/{id}/reports` (reason enum + optional comment, one open Report per user per Job). Admin bootstrap via env promotion and CLI `grant-admin`. Admin endpoints: list/filter Reports, resolve/dismiss, hide/restore Jobs (excluded from public reads and discovery while hidden, retained), suspend/unsuspend Users (blocks login, invalidates tokens, hides their Companies' Jobs from discovery).

**Blocked by:** 06

**Status:** ready-for-agent

- [ ] Reporting works for published Jobs; duplicate open report is 409; invalid reason is 422.
- [ ] Non-admins get 403 on admin endpoints; bootstrapped admin gets access.
- [ ] Hiding removes the Job from public discovery and GET by ID (404); restoring brings it back.
- [ ] Suspending blocks login and existing tokens, hides the user's Companies' Jobs from discovery; unsuspending restores them.
