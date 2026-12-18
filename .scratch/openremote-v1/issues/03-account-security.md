# 03: Account security: verification, password reset, API tokens

**What to build:** Pluggable mailer (in-memory/console in dev; SMTP via env). Verification mail sent on signup but non-blocking; reset-request → emailed token → reset-confirm flow; personal API tokens (create, list, revoke, usable as bearer). Tokens are never returned in list/profile responses and stored hashed.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Signup places a verification mail in the outbox; verifying via `/v1/auth/verify-email` marks the user verified; expired/reused tokens fail.
- [ ] Password reset request emails a token; confirm changes the password and old password no longer logs in.
- [ ] API token created once (plaintext returned only then), authenticates as bearer, listed without secret, revocable so it stops working.
