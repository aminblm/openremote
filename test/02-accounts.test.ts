import { describe, expect, it } from 'vitest';
import { createClock, registerUser, withServer } from './harness.js';

describe('accounts', () => {
  it('registers, signs in and identifies the current user', async () => {
    await withServer(async (server) => {
      const reg = await server.request('POST', '/v1/auth/register', {
        body: { email: 'Ada@Example.com', password: 'password123' },
      });
      expect(reg.status).toBe(201);
      expect(reg.body.user.email).toBe('ada@example.com');
      expect(reg.body.user.is_admin).toBe(false);
      expect(reg.body.user.email_verified).toBe(false);
      expect(reg.body.tokens.token_type).toBe('Bearer');
      expect(reg.body.tokens.access_token).toBeTruthy();

      const me = await server.request('GET', '/v1/me', { token: reg.body.tokens.access_token });
      expect(me.status).toBe(200);
      expect(me.body.id).toBe(reg.body.user.id);
      expect(me.body.email).toBe('ada@example.com');

      const login = await server.request('POST', '/v1/auth/login', {
        body: { email: 'ADA@example.com', password: 'password123' },
      });
      expect(login.status).toBe(200);
      expect(login.body.user.id).toBe(reg.body.user.id);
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
