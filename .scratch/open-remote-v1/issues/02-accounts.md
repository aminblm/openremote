# 02: Register, sign in, and identify the current user

**What to build:** Signup with email + password, login returning an opaque bearer access token plus refresh token, token refresh, logout, and `GET /v1/me`. Passwords stored hashed with scrypt; failures return `problem+json` 401/409/422.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Register → login → `GET /v1/me` works over HTTP; duplicate email returns 409; weak/invalid input returns 422 with field errors.
- [ ] Wrong password and missing/invalid/expired tokens return 401.
- [ ] Refresh issues a new token pair; logout revokes the session.
- [ ] Admin flag and verification state visible on `/v1/me`.
