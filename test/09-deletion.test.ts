import { describe, expect, it } from 'vitest';
import { createClock, createCompany, createJob, makeAdmin, registerUser, withServer } from './harness.js';

describe('account deletion, ownership transfer and company deletion', () => {
  it('blocks sole owners, requires the right password, and anonymizes on deletion', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const owner = await registerUser(server, 'owner@example.com');
      const admin = await registerUser(server, 'admin@example.com');
      await makeAdmin(server, admin);
      const company = await createCompany(server, owner.token);
      const job = await createJob(server, owner.token, company.id);
      const apiToken = await server.request('POST', '/v1/me/api-tokens', {
        token: owner.token,
        body: { name: 'bot' },
      });
      // Owner reports someone else's job so we can check report retention.
      const otherOwner = await registerUser(server, 'other@example.com');
      const otherCompany = await createCompany(server, otherOwner.token, 'Other');
      const otherJob = await createJob(server, otherOwner.token, otherCompany.id);
      await server.request('POST', `/v1/jobs/${otherJob.id}/reports`, {
        token: owner.token,
        body: { reason: 'spam' },
      });
      await server.request('PUT', `/v1/me/saved-jobs/${otherJob.id}`, { token: owner.token });

      const noPassword = await server.request('DELETE', '/v1/me', { token: owner.token, body: {} });
      expect(noPassword.status).toBe(422);
      const wrongPassword = await server.request('DELETE', '/v1/me', {
        token: owner.token,
        body: { password: 'not-my-password' },
      });
      expect(wrongPassword.status).toBe(403);
      const soleOwner = await server.request('DELETE', '/v1/me', {
        token: owner.token,
        body: { password: owner.password },
      });
      expect(soleOwner.status).toBe(409);

      // Transfer ownership to a new member, then deletion works.
      const successor = await registerUser(server, 'successor@example.com');
      await server.request('POST', `/v1/companies/${company.id}/members`, {
        token: owner.token,
        body: { email: successor.email, role: 'owner' },
      });
      const deleted = await server.request('DELETE', '/v1/me', {
        token: owner.token,
        body: { password: owner.password },
      });
      expect(deleted.status).toBe(204);

      // Old credentials and tokens are dead.
      expect((await server.request('GET', '/v1/me', { token: owner.token })).status).toBe(401);
      expect((await server.request('GET', '/v1/me', { token: apiToken.body.token })).status).toBe(401);
      expect(
        (await server.request('POST', '/v1/auth/login', { body: { email: owner.email, password: owner.password } }))
          .status,
      ).toBe(401);

      // Memberships removed, jobs still owned by the company with the successor.
      const members = await server.request('GET', `/v1/companies/${company.id}/members`, {
        token: successor.token,
      });
      expect(members.body.data.map((m: { email: string }) => m.email)).toEqual([successor.email]);
      expect((await server.request('GET', `/v1/jobs/${job.id}`)).status).toBe(200);

      // Saved jobs are gone: a new user with the same email can register and has nothing saved.
      clock.advance(60_000);
      const reincarnated = await registerUser(server, 'owner@example.com');
      expect((await server.request('GET', '/v1/me/saved-jobs', { token: reincarnated.token })).body.data).toEqual([]);

      // The report survives with an anonymized reporter.
      const reports = await server.request('GET', '/v1/admin/reports', { token: admin.token });
      expect(reports.body.data).toHaveLength(1);
      expect(reports.body.data[0].reporter).toEqual({ id: owner.id, email: null });
    },
      { clock },
    );
  });

  it('lets members delete their account without owning companies', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const member = await registerUser(server, 'member@example.com');
      const company = await createCompany(server, owner.token);
      await server.request('POST', `/v1/companies/${company.id}/members`, {
        token: owner.token,
        body: { email: member.email },
      });

      const deleted = await server.request('DELETE', '/v1/me', {
        token: member.token,
        body: { password: member.password },
      });
      expect(deleted.status).toBe(204);
      const members = await server.request('GET', `/v1/companies/${company.id}/members`, { token: owner.token });
      expect(members.body.data.map((m: { email: string }) => m.email)).toEqual([owner.email]);
    });
  });

  it('deletes a company with its jobs, reports and saved links, unblocking account deletion', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const admin = await registerUser(server, 'admin@example.com');
      await makeAdmin(server, admin);
      const seeker = await registerUser(server, 'seeker@example.com');
      const company = await createCompany(server, owner.token);
      const job = await createJob(server, owner.token, company.id);

      expect((await server.request('DELETE', `/v1/companies/${company.id}`, { token: seeker.token })).status).toBe(403);
      expect((await server.request('DELETE', `/v1/companies/${company.id}`)).status).toBe(401);

      await server.request('PUT', `/v1/me/saved-jobs/${job.id}`, { token: seeker.token });
      await server.request('POST', `/v1/jobs/${job.id}/reports`, { token: seeker.token, body: { reason: 'spam' } });

      const deleted = await server.request('DELETE', `/v1/companies/${company.id}`, { token: owner.token });
      expect(deleted.status).toBe(204);

      expect((await server.request('GET', `/v1/companies/${company.id}`)).status).toBe(404);
      expect((await server.request('GET', `/v1/jobs/${job.id}`)).status).toBe(404);
      expect((await server.request('GET', '/v1/jobs')).body.pagination.total).toBe(0);
      expect((await server.request('GET', '/v1/me/saved-jobs', { token: seeker.token })).body.data).toEqual([]);
      expect((await server.request('GET', '/v1/admin/reports', { token: admin.token })).body.data).toEqual([]);

      // Deletion of the now company-less owner succeeds.
      const account = await server.request('DELETE', '/v1/me', {
        token: owner.token,
        body: { password: owner.password },
      });
      expect(account.status).toBe(204);
    });
  });
});
