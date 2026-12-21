import { describe, expect, it } from 'vitest';
import { codeFromMail, createClock, lastMailTo, registerUser, withServer } from './harness.js';

describe('accounts', () => {
  it('registers with an emailed code, signs in with an emailed code and identifies the current user', async () => {
    await withServer(async (server) => {
      const reg = await server.request('POST', '/v1/auth/register', {
        body: { email: 'Ada@Example.com', password: 'password123' },
      });
      expect(reg.status).toBe(202);
      expect(reg.body.otp_required).toBe(true);
      expect(reg.body.challenge_token).toBeTruthy();
      expect(reg.body.expires_at).toBeTruthy();
      expect(reg.body.user).toBeUndefined();
      expect(reg.body.tokens).toBeUndefined();

      // No User exists until the emailed code is verified.
      const early = await server.request('POST', '/v1/auth/login', {
        body: { email: 'ada@example.com', password: 'password123' },
      });
      expect(early.status).toBe(401);

      const signupMail = lastMailTo(server, 'ada@example.com');
      expect(signupMail.subject).toBe('Verify your openremote email');
      const verified = await server.request('POST', '/v1/auth/otp/verify', {
        body: { challenge_token: reg.body.challenge_token, code: codeFromMail(signupMail) },
      });
      expect(verified.status).toBe(200);
      expect(verified.body.user.email).toBe('ada@example.com');
      expect(verified.body.user.is_admin).toBe(false);
      expect(verified.body.user.email_verified).toBe(true);
      expect(verified.body.tokens.token_type).toBe('Bearer');
      expect(verified.body.tokens.access_token).toBeTruthy();

      const me = await server.request('GET', '/v1/me', { token: verified.body.tokens.access_token });
      expect(me.status).toBe(200);
      expect(me.body.id).toBe(verified.body.user.id);
      expect(me.body.email).toBe('ada@example.com');

      const login = await server.request('POST', '/v1/auth/login', {
        body: { email: 'ADA@example.com', password: 'password123' },
      });
      expect(login.status).toBe(202);
      expect(login.body.otp_required).toBe(true);
      expect(login.body.tokens).toBeUndefined();
      const loginMail = lastMailTo(server, 'ada@example.com');
      expect(loginMail.subject).toBe('Your openremote sign-in code');
      const loggedIn = await server.request('POST', '/v1/auth/otp/verify', {
        body: { challenge_token: login.body.challenge_token, code: codeFromMail(loginMail) },
      });
      expect(loggedIn.status).toBe(200);
      expect(loggedIn.body.user.id).toBe(verified.body.user.id);
      expect(loggedIn.body.user.email_verified).toBe(true);
    });
  });

  it('rejects duplicate emails case-insensitively', async () => {
    await withServer(async (server) => {
      await registerUser(server, 'dup@example.com');
      const res = await server.request('POST', '/v1/auth/register', {
        body: { email: 'DUP@example.com', password: 'password123' },
      });
      expect(res.status).toBe(409);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
    });
  });

  it('reports field-level validation errors', async () => {
    await withServer(async (server) => {
      const res = await server.request('POST', '/v1/auth/register', {
        body: { email: 'not-an-email', password: 'short' },
      });
      expect(res.status).toBe(422);
      const paths = res.body.errors.map((e: { path: string }) => e.path);
      expect(paths).toContain('email');
      expect(paths).toContain('password');
    });
  });

  it('rejects bad credentials and missing or invalid tokens', async () => {
    await withServer(async (server) => {
      const user = await registerUser(server, 'grace@example.com');
      const wrong = await server.request('POST', '/v1/auth/login', {
        body: { email: user.email, password: 'wrong-password' },
      });
      expect(wrong.status).toBe(401);
      const unknown = await server.request('POST', '/v1/auth/login', {
        body: { email: 'nobody@example.com', password: 'password123' },
      });
      expect(unknown.status).toBe(401);

      expect((await server.request('GET', '/v1/me')).status).toBe(401);
      expect((await server.request('GET', '/v1/me', { token: 'garbage' })).status).toBe(401);
    });
  });

  it('refreshes and revokes sessions', async () => {
    await withServer(async (server) => {
      const user = await registerUser(server, 'linus@example.com');
      const refreshed = await server.request('POST', '/v1/auth/refresh', {
        body: { refresh_token: user.refresh_token },
      });
      expect(refreshed.status).toBe(200);
      expect(refreshed.body.tokens.access_token).not.toBe(user.token);

      // Old access token was part of the rotated session and is now dead.
      expect((await server.request('GET', '/v1/me', { token: user.token })).status).toBe(401);
      expect((await server.request('GET', '/v1/me', { token: refreshed.body.tokens.access_token })).status).toBe(200);

      // Refresh tokens are single use.
      const reused = await server.request('POST', '/v1/auth/refresh', {
        body: { refresh_token: user.refresh_token },
      });
      expect(reused.status).toBe(401);

      const newToken = refreshed.body.tokens.access_token as string;
      const logout = await server.request('POST', '/v1/auth/logout', { token: newToken });
      expect(logout.status).toBe(204);
      expect((await server.request('GET', '/v1/me', { token: newToken })).status).toBe(401);
    });
  });

  it('expires access tokens while refresh tokens keep working', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const user = await registerUser(server, 'time@example.com');
        clock.advance(16 * 60 * 1000); // past the 15 minute access TTL
        expect((await server.request('GET', '/v1/me', { token: user.token })).status).toBe(401);
        const refreshed = await server.request('POST', '/v1/auth/refresh', {
          body: { refresh_token: user.refresh_token },
        });
        expect(refreshed.status).toBe(200);
        expect((await server.request('GET', '/v1/me', { token: refreshed.body.tokens.access_token })).status).toBe(200);
      },
      { clock },
    );
  });
});
