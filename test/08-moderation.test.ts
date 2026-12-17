import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createCompany, createJob, makeAdmin, registerUser, withServer } from './harness.js';

const MISSING = '00000000-0000-4000-8000-000000000000';

describe('reports and admin moderation', () => {
  it('lets users report a job once while open and rejects invalid reports', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const reporter = await registerUser(server, 'reporter@example.com');
      const other = await registerUser(server, 'other@example.com');
      const company = await createCompany(server, owner.token);
      const job = await createJob(server, owner.token, company.id);

      expect((await server.request('POST', `/v1/jobs/${job.id}/reports`, { body: { reason: 'spam' } })).status).toBe(401);

      const invalid = await server.request('POST', `/v1/jobs/${job.id}/reports`, {
        token: reporter.token,
        body: { reason: 'boring' },
      });
      expect(invalid.status).toBe(422);

      const created = await server.request('POST', `/v1/jobs/${job.id}/reports`, {
        token: reporter.token,
        body: { reason: 'misleading', comment: 'Salary looks fabricated' },
      });
      expect(created.status).toBe(201);
      expect(created.body.status).toBe('open');
      expect(created.body.reason).toBe('misleading');
      expect(created.body.comment).toBe('Salary looks fabricated');
      expect(created.body.reporter).toEqual({ id: reporter.id, email: reporter.email });
      expect(created.body.job).toMatchObject({ id: job.id, title: job.title, hidden: false });

      const duplicate = await server.request('POST', `/v1/jobs/${job.id}/reports`, {
        token: reporter.token,
        body: { reason: 'spam' },
      });
      expect(duplicate.status).toBe(409);

      const otherReport = await server.request('POST', `/v1/jobs/${job.id}/reports`, {
        token: other.token,
        body: { reason: 'spam' },
      });
      expect(otherReport.status).toBe(201);

      expect((await server.request('POST', `/v1/jobs/${MISSING}/reports`, { token: other.token, body: { reason: 'spam' } })).status).toBe(404);
    });
  });

  it('bootstraps admins via env on startup and the CLI, and guards admin endpoints', async () => {
    let adminEmail = '';
    await withServer(async (server) => {
      const user = await registerUser(server, 'founder@example.com');
      adminEmail = user.email;
    });
    // Boot again without resetting the database, with ADMIN_EMAIL set.
    await withServer(
      async (server) => {
        const user = await registerUser(server, 'not-admin@example.com');
        // Founder was promoted at startup.
        expect((await server.request('GET', '/v1/me', { token: (await server.request('POST', '/v1/auth/login', { body: { email: adminEmail, password: 'password123' } })).body.tokens.access_token })).body.is_admin).toBe(true);

        expect((await server.request('GET', '/v1/admin/reports')).status).toBe(401);
        expect((await server.request('GET', '/v1/admin/reports', { token: user.token })).status).toBe(403);
        expect((await server.request('POST', `/v1/admin/users/${user.id}/suspend`, { token: user.token })).status).toBe(403);
        expect((await server.request('GET', '/v1/me', { token: user.token })).body.is_admin).toBe(false);
      },
      { env: { ADMIN_EMAIL: adminEmail }, reset: false },
    );

    // CLI grant-admin against the same test database.
    await withServer(async (server) => {
      const cliUser = await registerUser(server, 'cli-admin@example.com');
      const dbFile = path.resolve('.test-db.json');
      const databaseUrl = process.env.TEST_DATABASE_URL ?? (JSON.parse((await import('node:fs')).readFileSync(dbFile, 'utf8')) as { url: string }).url;
      execFileSync(
        process.execPath,
        [path.resolve('node_modules/tsx/dist/cli.mjs'), 'src/cli.ts', 'grant-admin', cliUser.email],
        {
          env: { ...process.env, DATABASE_URL: databaseUrl },
          stdio: 'pipe',
        },
      );
      const me = await server.request('GET', '/v1/me', { token: cliUser.token });
      expect(me.body.is_admin).toBe(true);
    });
  });

  it('lets admins list, resolve and dismiss reports', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const admin = await registerUser(server, 'admin@example.com');
      await makeAdmin(server, admin);
      const reporter = await registerUser(server, 'reporter@example.com');
      const company = await createCompany(server, owner.token);
      const job = await createJob(server, owner.token, company.id);

      const r1 = await server.request('POST', `/v1/jobs/${job.id}/reports`, {
        token: reporter.token,
        body: { reason: 'spam' },
      });
      const r2 = await server.request('POST', `/v1/jobs/${job.id}/reports`, {
        token: owner.token,
        body: { reason: 'other', comment: 'test' },
      });

      const open = await server.request('GET', '/v1/admin/reports', { token: admin.token });
      expect(open.status).toBe(200);
      expect(open.body.data.map((r: { id: string }) => r.id).sort()).toEqual([r1.body.id, r2.body.id].sort());

      const badFilter = await server.request('GET', '/v1/admin/reports?status=weird', { token: admin.token });
      expect(badFilter.status).toBe(422);

      const resolved = await server.request('PATCH', `/v1/admin/reports/${r1.body.id}`, {
        token: admin.token,
        body: { status: 'resolved' },
      });
      expect(resolved.status).toBe(200);
      expect(resolved.body.status).toBe('resolved');
      expect(resolved.body.resolved_at).toBe(server.clock().toISOString());

      const again = await server.request('PATCH', `/v1/admin/reports/${r1.body.id}`, {
        token: admin.token,
        body: { status: 'dismissed' },
      });
      expect(again.status).toBe(409);

      const dismissed = await server.request('PATCH', `/v1/admin/reports/${r2.body.id}`, {
        token: admin.token,
        body: { status: 'dismissed' },
      });
      expect(dismissed.status).toBe(200);

      expect((await server.request('GET', '/v1/admin/reports', { token: admin.token })).body.data).toEqual([]);
      const all = await server.request('GET', '/v1/admin/reports?status=all', { token: admin.token });
      expect(all.body.data).toHaveLength(2);
      const resolvedOnly = await server.request('GET', '/v1/admin/reports?status=resolved', { token: admin.token });
      expect(resolvedOnly.body.data.map((r: { id: string }) => r.id)).toEqual([r1.body.id]);

      // Once resolved, the same user may report again.
      const reopened = await server.request('POST', `/v1/jobs/${job.id}/reports`, {
        token: reporter.token,
        body: { reason: 'fraud' },
      });
      expect(reopened.status).toBe(201);

      const badBody = await server.request('PATCH', `/v1/admin/reports/${r2.body.id}`, {
        token: admin.token,
        body: { status: 'open' },
      });
      expect(badBody.status).toBe(422);
      expect((await server.request('PATCH', `/v1/admin/reports/${MISSING}`, { token: admin.token, body: { status: 'resolved' } })).status).toBe(404);
    });
  });

  it('hides and restores jobs, removing them from all public reads', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const admin = await registerUser(server, 'admin@example.com');
      await makeAdmin(server, admin);
      const reporter = await registerUser(server, 'reporter@example.com');
      const company = await createCompany(server, owner.token);
      const job = await createJob(server, owner.token, company.id, { title: 'Dodgy Job' });
      await server.request('POST', `/v1/jobs/${job.id}/reports`, { token: reporter.token, body: { reason: 'fraud' } });

      expect((await server.request('POST', `/v1/admin/jobs/${job.id}/hide`, { token: owner.token })).status).toBe(403);
      const hidden = await server.request('POST', `/v1/admin/jobs/${job.id}/hide`, { token: admin.token });
      expect(hidden.status).toBe(200);
      expect(hidden.body.status).toBe('hidden');

      expect((await server.request('GET', `/v1/jobs/${job.id}`)).status).toBe(404);
      expect((await server.request('GET', `/v1/jobs/${job.id}`, { token: owner.token })).status).toBe(404);
      expect((await server.request('GET', '/v1/jobs')).body.pagination.total).toBe(0);
      expect((await server.request('GET', `/v1/companies/${company.id}/jobs`)).body.data).toEqual([]);
      expect((await server.request('PATCH', `/v1/jobs/${job.id}`, { token: owner.token, body: { title: 'X' } })).status).toBe(404);
      expect((await server.request('POST', `/v1/jobs/${job.id}/close`, { token: owner.token })).status).toBe(404);
      expect((await server.request('PUT', `/v1/me/saved-jobs/${job.id}`, { token: reporter.token })).status).toBe(404);

      // Admins still see the record via the report queue (for audit).
      const reports = await server.request('GET', '/v1/admin/reports', { token: admin.token });
      expect(reports.body.data[0].job.hidden).toBe(true);
      const manage = await server.request('GET', `/v1/companies/${company.id}/manage/jobs`, { token: owner.token });
      expect(manage.body.data[0].status).toBe('hidden');

      const restored = await server.request('POST', `/v1/admin/jobs/${job.id}/restore`, { token: admin.token });
      expect(restored.status).toBe(200);
      expect(restored.body.status).toBe('published');
      expect((await server.request('GET', `/v1/jobs/${job.id}`)).status).toBe(200);
      expect((await server.request('GET', '/v1/jobs')).body.pagination.total).toBe(1);
    });
  });

  it('suspends a user, blocking login and tokens and hiding their companies jobs until lifted', async () => {
    await withServer(async (server) => {
      const admin = await registerUser(server, 'admin@example.com');
      await makeAdmin(server, admin);
      const owner = await registerUser(server, 'owner@example.com');
      const company = await createCompany(server, owner.token);
      const job = await createJob(server, owner.token, company.id);
      const apiToken = await server.request('POST', '/v1/me/api-tokens', {
        token: owner.token,
        body: { name: 'bot' },
      });
      const bystander = await registerUser(server, 'bystander@example.com');
      const bystanderCompany = await createCompany(server, bystander.token, 'Other Co');
      await createJob(server, bystander.token, bystanderCompany.id, { title: 'Unaffected Job' });

      expect((await server.request('POST', `/v1/admin/users/${admin.id}/suspend`, { token: admin.token })).status).toBe(422);
      expect((await server.request('POST', `/v1/admin/users/${MISSING}/suspend`, { token: admin.token })).status).toBe(404);

      const suspended = await server.request('POST', `/v1/admin/users/${owner.id}/suspend`, { token: admin.token });
      expect(suspended.status).toBe(200);
      expect(suspended.body.suspended).toBe(true);
      expect(suspended.body.email).toBe(owner.email);

      // Login blocked, existing sessions and API tokens invalidated.
      const login = await server.request('POST', '/v1/auth/login', {
        body: { email: owner.email, password: 'password123' },
      });
      expect(login.status).toBe(403);
      expect((await server.request('GET', '/v1/me', { token: owner.token })).status).toBe(401);
      expect((await server.request('GET', '/v1/me', { token: apiToken.body.token })).status).toBe(401);

      // Their company's jobs disappear from discovery and public reads; others remain.
      const list = await server.request('GET', '/v1/jobs');
      expect(list.body.data.map((j: { title: string }) => j.title)).toEqual(['Unaffected Job']);
      expect((await server.request('GET', `/v1/jobs/${job.id}`)).status).toBe(404);
      expect((await server.request('GET', `/v1/companies/${company.id}/jobs`)).body.data).toEqual([]);

      const unsuspended = await server.request('POST', `/v1/admin/users/${owner.id}/unsuspend`, { token: admin.token });
      expect(unsuspended.status).toBe(200);
      expect(unsuspended.body.suspended).toBe(false);
      expect((await server.request('GET', `/v1/jobs/${job.id}`)).status).toBe(200);
      expect((await server.request('GET', '/v1/jobs')).body.pagination.total).toBe(2);
      // Old tokens stay dead; the user signs in again.
      expect((await server.request('GET', '/v1/me', { token: owner.token })).status).toBe(401);
      const relogin = await server.request('POST', '/v1/auth/login', {
        body: { email: owner.email, password: 'password123' },
      });
      expect(relogin.status).toBe(200);
    });
  });
});
