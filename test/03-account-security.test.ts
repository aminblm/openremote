import { describe, expect, it } from 'vitest';
import { codeFromMail, createClock, lastMailTo, registerUser, tokenFromMail, withServer } from './harness.js';

describe('account security', () => {
  it('resets a password via an emailed token', async () => {
    await withServer(async (server) => {
      const user = await registerUser(server, 'reset@example.com', 'oldpassword1');
      const request = await server.request('POST', '/v1/auth/password-reset/request', {
        body: { email: 'unknown@example.com' },
      });
      expect(request.status).toBe(202);
      expect(request.body.accepted).toBe(true);
      expect(server.mailer.outbox.some((m) => m.to === 'unknown@example.com')).toBe(false);

      const known = await server.request('POST', '/v1/auth/password-reset/request', {
        body: { email: user.email },
      });
      expect(known.status).toBe(202);
      const token = tokenFromMail(lastMailTo(server, user.email));

      const confirm = await server.request('POST', '/v1/auth/password-reset/confirm', {
        body: { token, new_password: 'newpassword2' },
      });
      expect(confirm.status).toBe(200);
      expect(confirm.body.reset).toBe(true);

      // Existing sessions were revoked and the old password no longer works.
      expect((await server.request('GET', '/v1/me', { token: user.token })).status).toBe(401);
      expect(
        (await server.request('POST', '/v1/auth/login', { body: { email: user.email, password: 'oldpassword1' } }))
          .status,
      ).toBe(401);
      const relogin = await server.request('POST', '/v1/auth/login', {
        body: { email: user.email, password: 'newpassword2' },
      });
      expect(relogin.status).toBe(202);
      const verified = await server.request('POST', '/v1/auth/otp/verify', {
        body: {
          challenge_token: relogin.body.challenge_token,
          code: codeFromMail(lastMailTo(server, user.email)),
        },
      });
      expect(verified.status).toBe(200);
      expect(verified.body.tokens.access_token).toBeTruthy();

      const reused = await server.request('POST', '/v1/auth/password-reset/confirm', {
        body: { token, new_password: 'anotherpass3' },
      });
      expect(reused.status).toBe(400);
    });
  });

  it('creates, lists, uses and revokes personal API tokens', async () => {
    await withServer(async (server) => {
      const user = await registerUser(server, 'automation@example.com');
      const missingName = await server.request('POST', '/v1/me/api-tokens', { token: user.token, body: {} });
      expect(missingName.status).toBe(422);

      const created = await server.request('POST', '/v1/me/api-tokens', {
        token: user.token,
        body: { name: 'CI deploy' },
      });
      expect(created.status).toBe(201);
      expect(created.body.token).toMatch(/^or_/);
      expect(created.body.token_prefix).toBe(created.body.token.slice(0, 11));
      const plaintext = created.body.token as string;

      // The API token authenticates as the user.
      const me = await server.request('GET', '/v1/me', { token: plaintext });
      expect(me.status).toBe(200);
      expect(me.body.email).toBe(user.email);

      const list = await server.request('GET', '/v1/me/api-tokens', { token: user.token });
      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0].name).toBe('CI deploy');
      expect(list.body.data[0]).not.toHaveProperty('token');
      expect(list.body.data[0]).not.toHaveProperty('token_hash');

      const revoke = await server.request('DELETE', `/v1/me/api-tokens/${created.body.id}`, { token: user.token });
      expect(revoke.status).toBe(204);
      expect((await server.request('GET', '/v1/me', { token: plaintext })).status).toBe(401);
      expect((await server.request('GET', '/v1/me/api-tokens', { token: user.token })).body.data).toHaveLength(0);

      const unknown = await server.request('DELETE', '/v1/me/api-tokens/00000000-0000-4000-8000-000000000000', {
        token: user.token,
      });
      expect(unknown.status).toBe(404);
    });
  });
});
