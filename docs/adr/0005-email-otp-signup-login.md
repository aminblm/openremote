# 0005 - Mandatory email OTP for signup and login

## Status

Accepted. Supersedes the non-blocking email verification decision and its consequences in [0002](0002-self-hostable-spec-first.md). Builds on the same-origin web client in [0003](0003-same-origin-spa-web-frontend.md).

## Context

ADR 0002 made email verification non-blocking: signup and login issued tokens immediately and emailed an optional link that could verify the address later. That let anyone register with an address they did not control and let a stolen password sign in without proving access to the account's email.

The choices considered were:

1. **Keep the optional verification link.** Smallest change, but does not prove email ownership before account creation or sign-in.
2. **Require a sign-in link (magic link) instead of password.** Removes passwords but changes the existing email+password contract and needs the link to open the app origin.
3. **Require a 6-digit email OTP after password verification.** Keeps email+password, works in any mail client and the same-origin web app, and makes the emailed code a second factor for signup and each new password login.

Option 3 closes both gaps without turning openremote into a passwordless or full identity provider.

## Decision

- **Pending signup, no premature User.** `POST /v1/auth/register` validates the email and password, rejects an existing verified email with `409`, and stores the pending password hash in an `otp_challenges` row instead of creating a `users` row. It emails a 6-digit code and returns `202 { otp_required: true, challenge_token, expires_at }` with no User or tokens.
- **Password login requires a code.** `POST /v1/auth/login` checks credentials, deleted and suspended state exactly as before. Correct credentials send a fresh code and return `202 { otp_required: true, challenge_token, expires_at }` with no User or tokens. Bad credentials send no mail and return `401`; suspended and deleted accounts keep their existing `403`/`401` responses.
- **Verification completes the action.** `POST /v1/auth/otp/verify { challenge_token, code }` returns `200 { user, tokens }` and consumes the challenge. A pending signup creates the `User` with `verified_at` set; a login signs the existing User in and sets `verified_at` for legacy unverified accounts. Wrong codes increment attempts and return `400`; a consumed, invalidated, expired or exhausted challenge is rejected. Five wrong codes invalidate the challenge so both verify and resend reject it until the user starts over.
- **Resend keeps the challenge.** `POST /v1/auth/otp/resend { challenge_token }` returns `202 { accepted: true, expires_at }` after the per-email and per-purpose cooldown. It keeps the same challenge token, generates a new code, resets the expiry to `OTP_TTL_SECONDS` (default 600) and resets attempts to zero; the previous code is no longer valid. Earlier pending challenges for the same lowercased email and purpose are invalidated only after the new mail is delivered.
- **Cooldown and mail failures.** Initial sends and resends share a per lowercased-email-and-purpose cooldown of `OTP_RESEND_COOLDOWN_SECONDS` (default 60). Requests inside the cooldown return `429` with `Retry-After`. If OTP mail delivery fails, the endpoint returns `503` and leaves no usable challenge: a failed initial send removes the pending challenge, and a failed resend invalidates the challenge. A retried signup replaces the pending signup, so the latest password is the one that takes effect.
- **Message content.** OTP emails contain only the 6-digit code, its 10-minute expiry and ignore-if-not-requested wording; they contain no link. Subjects are `Verify your openremote email` for signup and `Your openremote sign-in code` for login. Codes and challenge tokens are stored hashed, never in plaintext.
- **Removed link verification.** `/v1/auth/verify-email` and `/v1/auth/verify-email/resend` are removed. `email_tokens` is used only for password reset; reset remains a single-use expiring emailed link and its mail remains non-blocking (generic `202`).
- **Exemptions.** Existing sessions, `/v1/auth/refresh` and personal API tokens remain usable without a new OTP. Password reset still works by link; the next new password login requires an OTP.
- **Web verification page.** Login and signup store `{ challenge_token, email, purpose, return_to, expires_at, last_sent_at }` in `sessionStorage` (the token never appears in the URL) and navigate to `/verify-otp`. The page shows the destination email, six single-digit inputs with auto-advance, backspace and paste support, an explicit disabled-until-complete **Verify code** button, Enter-to-submit and no auto-submit on the sixth digit, a **Resend code** button with a 60-second cooldown, and a **Start over** path for expired, exhausted or terminal challenges. Reloading keeps the challenge; Back/Cancel clears it and returns to login/register with no session; closing the tab abandons it. The old `/verify-email` route and the Account page verification/resend section are removed.

## Consequences

- New accounts always have a verified email before existing, and legacy unverified accounts become verified on their next login OTP. Stolen passwords alone no longer create a session.
- Signup and login now depend on mail delivery: an SMTP outage returns `503` and blocks those two actions. Operators must configure the mail transport. Password reset still accepts requests during an outage.
- The cooldown and rate limits bound code-email abuse, while five attempts bound guessing. Email possession remains the second factor; this is not MFA with a separate authenticator app and has no recovery codes.
- Pending signups and challenges are persisted until consumed, invalidated, expired or replaced; there is no background cleanup job, matching existing `email_tokens` and `sessions` retention behavior.
- The OpenAPI contract, backend tests, web tests, `.env.example`, README and both specs describe the OTP endpoints and page; migration `005_otp_challenges.sql` adds the challenge table.
