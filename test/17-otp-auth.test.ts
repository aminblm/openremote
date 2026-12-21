import { describe, expect, it } from 'vitest';
import { MemoryMailer } from '../src/mailer.js';
import {
  codeFromMail,
  createClock,
  lastMailTo,
  makeAdmin,
  registerUser,
  withServer,
} from './harness.js';

describe('email OTP authentication', () => {
  it('holds a pending signup and a retried signup replaces it after the cooldown', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const first = await server.request('POST', '/v1/auth/register', {
          body: { email: 'pending@example.com', password: 'firstpass123' },
        });
        expect(first.status).toBe(202);
        expect(first.body.otp_required).toBe(true);
        expect(first.body.challenge_token).toBeTruthy();
        expect(first.body.user).toBeUndefined();
        expect(first.body.tokens).toBeUndefined();

        // No account exists until the code is verified.
        const earlyLogin = await server.request('POST', '/v1/auth/login', {
          body: { email: 'pending@example.com', password: 'firstpass123' },
        });
        expect(earlyLogin.status).toBe(401);

        const tooSoon = await server.request('POST', '/v1/auth/register', {
          body: { email: 'PENDING@example.com', password: 'secondpass123' },
        });
        expect(tooSoon.status).toBe(429);
        expect(tooSoon.headers.get('content-type')).toContain('application/problem+json');
        expect(Number(tooSoon.headers.get('retry-after'))).toBeGreaterThan(0);

        const oldSignupMail = server.mailer.outbox[0];
        clock.advance(60_000);
        const second = await server.request('POST', '/v1/auth/register', {
          body: { email: 'pending@example.com', password: 'secondpass123' },
        });
        expect(second.status).toBe(202);
        expect(second.body.challenge_token).not.toBe(first.body.challenge_token);

        const oldVerify = await server.request('POST', '/v1/auth/otp/verify', {
          body: {
            challenge_token: first.body.challenge_token,
            code: codeFromMail(oldSignupMail),
          },
        });
        expect(oldVerify.status).toBe(400);

        const newMail = lastMailTo(server, 'pending@example.com');
        const verified = await server.request('POST', '/v1/auth/otp/verify', {
          body: { challenge_token: second.body.challenge_token, code: codeFromMail(newMail) },
        });
        expect(verified.status).toBe(200);
        expect(verified.body.user.email).toBe('pending@example.com');
        expect(verified.body.user.email_verified).toBe(true);

        // The latest retry's password is the one that took effect.
        expect(
          (
            await server.request('POST', '/v1/auth/login', {
              body: { email: 'pending@example.com', password: 'firstpass123' },
            })
          ).status,
        ).toBe(401);
        const login = await server.request('POST', '/v1/auth/login', {
          body: { email: 'pending@example.com', password: 'secondpass123' },
        });
        expect(login.status).toBe(202);
      },
      { clock },
    );
  });

  it('resends a fresh code for the same challenge after the cooldown and resets expiry', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const reg = await server.request('POST', '/v1/auth/register', {
          body: { email: 'resend@example.com', password: 'password123' },
        });
        expect(reg.status).toBe(202);
        const challengeToken = reg.body.challenge_token as string;
        const firstMail = lastMailTo(server, 'resend@example.com');
        const firstCode = codeFromMail(firstMail);

        const early = await server.request('POST', '/v1/auth/otp/resend', {
          body: { challenge_token: challengeToken },
        });
        expect(early.status).toBe(429);
        expect(Number(early.headers.get('retry-after'))).toBeGreaterThan(0);

        clock.advance(60_000);
        const resent = await server.request('POST', '/v1/auth/otp/resend', {
          body: { challenge_token: challengeToken },
        });
        expect(resent.status).toBe(202);
        expect(resent.body.accepted).toBe(true);
        expect(resent.body.expires_at).toBe(new Date(clock().getTime() + 600_000).toISOString());

        const freshMail = lastMailTo(server, 'resend@example.com');
        const freshCode = codeFromMail(freshMail);
        expect(freshCode).not.toBe(firstCode);

        // The old code is invalidated, but the same challenge token accepts the fresh code.
        const oldCode = await server.request('POST', '/v1/auth/otp/verify', {
          body: { challenge_token: challengeToken, code: firstCode },
        });
        expect(oldCode.status).toBe(400);
        expect(oldCode.body.detail).toMatch(/incorrect code/i);
        const fresh = await server.request('POST', '/v1/auth/otp/verify', {
          body: { challenge_token: challengeToken, code: freshCode },
        });
        expect(fresh.status).toBe(200);
        expect(fresh.body.user.email).toBe('resend@example.com');

        // The consumed challenge cannot be verified or resent again.
        const reused = await server.request('POST', '/v1/auth/otp/verify', {
          body: { challenge_token: challengeToken, code: freshCode },
        });
        expect(reused.status).toBe(400);
        const resendConsumed = await server.request('POST', '/v1/auth/otp/resend', {
          body: { challenge_token: challengeToken },
        });
        expect(resendConsumed.status).toBe(400);
      },
      { clock },
    );
  });

  it('rejects expired codes and expired resend attempts', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const reg = await server.request('POST', '/v1/auth/register', {
          body: { email: 'expired@example.com', password: 'password123' },
        });
        expect(reg.status).toBe(202);
        const challengeToken = reg.body.challenge_token as string;
        const code = codeFromMail(lastMailTo(server, 'expired@example.com'));

        clock.advance(600_000);
        const expired = await server.request('POST', '/v1/auth/otp/verify', {
          body: { challenge_token: challengeToken, code },
        });
        expect(expired.status).toBe(400);
        expect(expired.body.detail).toMatch(/invalid or expired/i);
        const resend = await server.request('POST', '/v1/auth/otp/resend', {
          body: { challenge_token: challengeToken },
        });
        expect(resend.status).toBe(400);

        const replacement = await server.request('POST', '/v1/auth/register', {
          body: { email: 'expired@example.com', password: 'password123' },
        });
        expect(replacement.status).toBe(202);
        const replacementCode = codeFromMail(lastMailTo(server, 'expired@example.com'));
        const verified = await server.request('POST', '/v1/auth/otp/verify', {
          body: { challenge_token: replacement.body.challenge_token, code: replacementCode },
        });
        expect(verified.status).toBe(200);
      },
      { clock },
    );
  });

  it('invalidates a challenge after five wrong codes and allows starting over', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const reg = await server.request('POST', '/v1/auth/register', {
          body: { email: 'attempts@example.com', password: 'password123' },
        });
        expect(reg.status).toBe(202);
        const challengeToken = reg.body.challenge_token as string;
        const code = codeFromMail(lastMailTo(server, 'attempts@example.com'));
        const wrong = code === '000000' ? '111111' : '000000';

        for (let attempt = 1; attempt <= 4; attempt += 1) {
          const res = await server.request('POST', '/v1/auth/otp/verify', {
            body: { challenge_token: challengeToken, code: wrong },
          });
          expect(res.status).toBe(400);
          expect(res.body.detail).toMatch(/incorrect code/i);
        }
        const fifth = await server.request('POST', '/v1/auth/otp/verify', {
          body: { challenge_token: challengeToken, code: wrong },
        });
        expect(fifth.status).toBe(400);
        expect(fifth.body.detail).toMatch(/too many attempts/i);

        const correctAfter = await server.request('POST', '/v1/auth/otp/verify', {
          body: { challenge_token: challengeToken, code },
        });
        expect(correctAfter.status).toBe(400);
        const resendAfter = await server.request('POST', '/v1/auth/otp/resend', {
          body: { challenge_token: challengeToken },
        });
        expect(resendAfter.status).toBe(400);
        expect(resendAfter.body.detail).toMatch(/too many attempts/i);

        clock.advance(60_000);
        const startOver = await server.request('POST', '/v1/auth/register', {
          body: { email: 'attempts@example.com', password: 'password123' },
        });
        expect(startOver.status).toBe(202);
        const newCode = codeFromMail(lastMailTo(server, 'attempts@example.com'));
        const verified = await server.request('POST', '/v1/auth/otp/verify', {
          body: { challenge_token: startOver.body.challenge_token, code: newCode },
        });
        expect(verified.status).toBe(200);
      },
      { clock },
    );
  });

  it('returns 503 when OTP mail fails and leaves no usable challenge', async () => {
    const mailer = new MemoryMailer();
    const send = mailer.send.bind(mailer);
    let failing = true;
    mailer.send = async (message) => {
      if (failing) throw new Error('SMTP unavailable');
      await send(message);
    };
    const clock = createClock();

    await withServer(
      async (server) => {
        const failed = await server.request('POST', '/v1/auth/register', {
          body: { email: 'mailfail@example.com', password: 'password123' },
        });
        expect(failed.status).toBe(503);
        expect(failed.headers.get('content-type')).toContain('application/problem+json');
        expect(server.mailer.outbox).toHaveLength(0);

        // A failed send leaves no cooldown or usable challenge behind.
        failing = false;
        const retry = await server.request('POST', '/v1/auth/register', {
          body: { email: 'mailfail@example.com', password: 'password123' },
        });
        expect(retry.status).toBe(202);
        const retryCode = codeFromMail(lastMailTo(server, 'mailfail@example.com'));
        const verified = await server.request('POST', '/v1/auth/otp/verify', {
          body: { challenge_token: retry.body.challenge_token, code: retryCode },
        });
        expect(verified.status).toBe(200);

        const second = await server.request('POST', '/v1/auth/register', {
          body: { email: 'resendfail@example.com', password: 'password123' },
        });
        expect(second.status).toBe(202);
        const secondCode = codeFromMail(lastMailTo(server, 'resendfail@example.com'));
        clock.advance(60_000);
        failing = true;
        const failedResend = await server.request('POST', '/v1/auth/otp/resend', {
          body: { challenge_token: second.body.challenge_token },
        });
        expect(failedResend.status).toBe(503);

        // Both the old code and resend are unusable after the failed resend.
        failing = false;
        const verifyAfterFailure = await server.request('POST', '/v1/auth/otp/verify', {
          body: { challenge_token: second.body.challenge_token, code: secondCode },
        });
        expect(verifyAfterFailure.status).toBe(400);
        const resendAfterFailure = await server.request('POST', '/v1/auth/otp/resend', {
          body: { challenge_token: second.body.challenge_token },
        });
        expect(resendAfterFailure.status).toBe(400);
      },
      { clock, mailer },
    );
  });

  it('requires a login code without disturbing existing sessions, refreshes or API tokens', async () => {
    await withServer(async (server) => {
      const user = await registerUser(server, 'signin@example.com');
      const apiToken = await server.request('POST', '/v1/me/api-tokens', {
        token: user.token,
        body: { name: 'automation' },
      });
      expect(apiToken.status).toBe(201);

      const mailCount = server.mailer.outbox.length;
      const wrongPassword = await server.request('POST', '/v1/auth/login', {
        body: { email: user.email, password: 'wrong-password' },
      });
      expect(wrongPassword.status).toBe(401);
      expect(server.mailer.outbox.length).toBe(mailCount);

      const login = await server.request('POST', '/v1/auth/login', {
        body: { email: user.email, password: user.password },
      });
      expect(login.status).toBe(202);
      expect(login.body.otp_required).toBe(true);
      expect(login.body.challenge_token).toBeTruthy();
      expect(login.body.user).toBeUndefined();
      expect(login.body.tokens).toBeUndefined();

      const loginMail = lastMailTo(server, user.email);
      expect(loginMail.subject).toBe('Your openremote sign-in code');
      expect(loginMail.text).toMatch(/\b\d{6}\b/);
      expect(loginMail.text).toMatch(/expires in 10 minutes/i);
      expect(loginMail.text).toMatch(/ignore/i);
      expect(loginMail.text).not.toContain('http');

      // Existing authentication keeps working without a new code.
      expect((await server.request('GET', '/v1/me', { token: user.token })).status).toBe(200);
      expect((await server.request('GET', '/v1/me', { token: apiToken.body.token })).status).toBe(200);
      const refreshed = await server.request('POST', '/v1/auth/refresh', {
        body: { refresh_token: user.refresh_token },
      });
      expect(refreshed.status).toBe(200);
      expect((await server.request('GET', '/v1/me', { token: refreshed.body.tokens.access_token })).status).toBe(200);

      const code = codeFromMail(loginMail);
      const wrongCode = code === '000000' ? '111111' : '000000';
      const badCode = await server.request('POST', '/v1/auth/otp/verify', {
        body: { challenge_token: login.body.challenge_token, code: wrongCode },
      });
      expect(badCode.status).toBe(400);
      expect(badCode.body.detail).toMatch(/incorrect code/i);

      const verified = await server.request('POST', '/v1/auth/otp/verify', {
        body: { challenge_token: login.body.challenge_token, code },
      });
      expect(verified.status).toBe(200);
      expect(verified.body.user.id).toBe(user.id);
      expect(verified.body.user.email_verified).toBe(true);
      const me = await server.request('GET', '/v1/me', { token: verified.body.tokens.access_token });
      expect(me.status).toBe(200);
      expect(me.body.email).toBe(user.email);

      const reused = await server.request('POST', '/v1/auth/otp/verify', {
        body: { challenge_token: login.body.challenge_token, code },
      });
      expect(reused.status).toBe(400);

      // Login sends share the per-email+purpose cooldown.
      const immediate = await server.request('POST', '/v1/auth/login', {
        body: { email: user.email, password: user.password },
      });
      expect(immediate.status).toBe(429);
      expect(Number(immediate.headers.get('retry-after'))).toBeGreaterThan(0);
    });
  });

  it('rejects suspended and deleted users when verifying or resending a login code', async () => {
    await withServer(async (server) => {
      const admin = await registerUser(server, 'admin@example.com');
      await makeAdmin(server, admin);
      const suspended = await registerUser(server, 'suspended@example.com');
      const suspendLogin = await server.request('POST', '/v1/auth/login', {
        body: { email: suspended.email, password: suspended.password },
      });
      expect(suspendLogin.status).toBe(202);
      const suspendCode = codeFromMail(lastMailTo(server, suspended.email));
      expect(
        (
          await server.request('POST', `/v1/admin/users/${suspended.id}/suspend`, {
            token: admin.token,
          })
        ).status,
      ).toBe(200);
      const suspendedVerify = await server.request('POST', '/v1/auth/otp/verify', {
        body: { challenge_token: suspendLogin.body.challenge_token, code: suspendCode },
      });
      expect(suspendedVerify.status).toBe(403);
      const suspendedResend = await server.request('POST', '/v1/auth/otp/resend', {
        body: { challenge_token: suspendLogin.body.challenge_token },
      });
      expect(suspendedResend.status).toBe(403);

      const deleted = await registerUser(server, 'deleted@example.com');
      const deleteLogin = await server.request('POST', '/v1/auth/login', {
        body: { email: deleted.email, password: deleted.password },
      });
      expect(deleteLogin.status).toBe(202);
      const deleteCode = codeFromMail(lastMailTo(server, deleted.email));
      expect(
        (
          await server.request('DELETE', '/v1/me', {
            token: deleted.token,
            body: { password: deleted.password },
          })
        ).status,
      ).toBe(204);
      const deletedVerify = await server.request('POST', '/v1/auth/otp/verify', {
        body: { challenge_token: deleteLogin.body.challenge_token, code: deleteCode },
      });
      expect(deletedVerify.status).toBe(401);
      const deletedResend = await server.request('POST', '/v1/auth/otp/resend', {
        body: { challenge_token: deleteLogin.body.challenge_token },
      });
      expect(deletedResend.status).toBe(401);
    });
  });

  it('verifies a legacy unverified account on its next login code', async () => {
    await withServer(async (server) => {
      const legacy = await registerUser(server, 'legacy@example.com');
      // Simulate an account created by the old non-blocking verification flow.
      await server.pool.query('UPDATE users SET verified_at = NULL WHERE id = $1', [legacy.id]);
      expect((await server.request('GET', '/v1/me', { token: legacy.token })).body.email_verified).toBe(false);

      const login = await server.request('POST', '/v1/auth/login', {
        body: { email: legacy.email, password: legacy.password },
      });
      expect(login.status).toBe(202);
      const code = codeFromMail(lastMailTo(server, legacy.email));
      const verified = await server.request('POST', '/v1/auth/otp/verify', {
        body: { challenge_token: login.body.challenge_token, code },
      });
      expect(verified.status).toBe(200);
      expect(verified.body.user.email_verified).toBe(true);
      expect((await server.request('GET', '/v1/me', { token: verified.body.tokens.access_token })).body.email_verified).toBe(
        true,
      );
    });
  });

  it('validates OTP request bodies and removes the old verification endpoints', async () => {
    await withServer(async (server) => {
      expect(
        (
          await server.request('POST', '/v1/auth/verify-email', {
            body: { token: 'legacy-token' },
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await server.request('POST', '/v1/auth/verify-email/resend', {
            token: 'some-session-token',
          })
        ).status,
      ).toBe(404);

      const reg = await server.request('POST', '/v1/auth/register', {
        body: { email: 'bodies@example.com', password: 'password123' },
      });
      expect(reg.status).toBe(202);
      const malformed = await server.request('POST', '/v1/auth/otp/verify', {
        body: { challenge_token: reg.body.challenge_token, code: '12345' },
      });
      expect(malformed.status).toBe(422);
      expect(malformed.body.errors[0].path).toBe('code');
      const unknown = await server.request('POST', '/v1/auth/otp/verify', {
        body: { challenge_token: 'unknown-challenge', code: '123456' },
      });
      expect(unknown.status).toBe(400);
      const unknownResend = await server.request('POST', '/v1/auth/otp/resend', {
        body: { challenge_token: 'unknown-challenge' },
      });
      expect(unknownResend.status).toBe(400);
    });
  });
});
