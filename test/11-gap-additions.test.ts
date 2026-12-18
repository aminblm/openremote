import { describe, expect, it } from 'vitest';
import {
  createClock,
  createCompany,
  lastMailTo,
  makeAdmin,
  registerUser,
  tokenFromMail,
  withServer,
} from './harness.js';

describe('wave-1 contract additions', () => {
  it('lists my companies with role, ordered by name', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const zeta = await createCompany(server, owner.token, 'Zeta Co');
      const alpha = await createCompany(server, owner.token, 'alpha Co');

      const res = await server.request('GET', '/v1/me/companies', { token: owner.token });
      expect(res.status).toBe(200);
      expect(res.body.data.map((c: { name: string }) => c.name)).toEqual(['alpha Co', 'Zeta Co']);
      expect(res.body.data[0].role).toBe('owner');
      expect(res.body.data[0].id).toBe(alpha.id);
      expect(res.body.data[1].id).toBe(zeta.id);

      expect((await server.request('GET', '/v1/me/companies')).status).toBe(401);
    });
  });

  it('searches users as admin with email, suspended and pagination', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const admin = await registerUser(server, 'admin@example.com');
        await makeAdmin(server, admin);
        clock.advance(1000);
        const alice = await registerUser(server, 'alice@example.com');
        clock.advance(1000);
        const bob = await registerUser(server, 'bob@other.test');
        clock.advance(1000);
        const carol = await registerUser(server, 'carol@example.com');

        const forbidden = await server.request('GET', '/v1/admin/users', { token: alice.token });
        expect(forbidden.status).toBe(403);

        const all = await server.request('GET', '/v1/admin/users', { token: admin.token });
        expect(all.status).toBe(200);
        expect(all.body.pagination).toEqual({ total: 4, limit: 20, offset: 0 });
        expect(all.body.data.map((u: { email: string }) => u.email)).toEqual([
          carol.email,
          bob.email,
          alice.email,
          admin.email,
        ]);

        const byEmail = await server.request('GET', '/v1/admin/users?email=EXAMPLE', { token: admin.token });
        expect(byEmail.body.pagination.total).toBe(3);
        expect(byEmail.body.data.every((u: { email: string }) => u.email.includes('example'))).toBe(true);

        const paged = await server.request('GET', '/v1/admin/users?limit=2&offset=1', { token: admin.token });
        expect(paged.body.data.map((u: { email: string }) => u.email)).toEqual([bob.email, alice.email]);
        expect(paged.body.pagination).toEqual({ total: 4, limit: 2, offset: 1 });

        await server.request('POST', `/v1/admin/users/${alice.id}/suspend`, { token: admin.token });
        const suspended = await server.request('GET', '/v1/admin/users?suspended=true', { token: admin.token });
        expect(suspended.body.data.map((u: { email: string }) => u.email)).toEqual([alice.email]);
        const active = await server.request('GET', '/v1/admin/users?suspended=false', { token: admin.token });
        expect(active.body.pagination.total).toBe(3);

        const bad = await server.request('GET', '/v1/admin/users?suspended=maybe', { token: admin.token });
        expect(bad.status).toBe(422);
        expect(bad.body.errors[0].path).toBe('suspended');
        expect((await server.request('GET', '/v1/admin/users?limit=0', { token: admin.token })).status).toBe(422);
      },
      { clock },
    );
  });

  it('emails APP_URL links and resends verification tokens while invalidating old ones', async () => {
    await withServer(
      async (server) => {
        const user = await registerUser(server, 'link@example.com');
        const mail = lastMailTo(server, user.email);
        const originalToken = tokenFromMail(mail);
        expect(mail.text).toContain(`https://jobs.example/verify-email?token=${originalToken}`);
        expect(mail.text).toMatch(/token: (\S+)/i);

        const unauthorized = await server.request('POST', '/v1/auth/verify-email/resend');
        expect(unauthorized.status).toBe(401);

        const resent = await server.request('POST', '/v1/auth/verify-email/resend', { token: user.token });
        expect(resent.status).toBe(202);
        expect(resent.body).toEqual({ accepted: true });
        const freshMail = lastMailTo(server, user.email);
        const freshToken = tokenFromMail(freshMail);
        expect(freshToken).not.toBe(originalToken);
        expect(freshMail.text).toContain(`https://jobs.example/verify-email?token=${freshToken}`);

        const old = await server.request('POST', '/v1/auth/verify-email', { body: { token: originalToken } });
        expect(old.status).toBe(400);
        const fresh = await server.request('POST', '/v1/auth/verify-email', { body: { token: freshToken } });
        expect(fresh.status).toBe(200);

        const mailCount = server.mailer.outbox.length;
        const again = await server.request('POST', '/v1/auth/verify-email/resend', { token: user.token });
        expect(again.status).toBe(202);
        expect(server.mailer.outbox.length).toBe(mailCount);

        const resetRequest = await server.request('POST', '/v1/auth/password-reset/request', {
          body: { email: user.email },
        });
        expect(resetRequest.status).toBe(202);
        const resetMail = lastMailTo(server, user.email);
        const resetToken = tokenFromMail(resetMail);
        expect(resetMail.text).toContain(`https://jobs.example/reset-password?token=${resetToken}`);
      },
      { env: { APP_URL: 'https://jobs.example/' } },
    );
  });
});
