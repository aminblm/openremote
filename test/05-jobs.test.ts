import { describe, expect, it } from 'vitest';
import { createClock, createCompany, createJob, registerUser, withServer } from './harness.js';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('job lifecycle', () => {
  it('publishes a fully-remote job with defaults and returns it publicly', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const owner = await registerUser(server, 'owner@example.com');
        const company = await createCompany(server, owner.token);
        const res = await server.request('POST', `/v1/companies/${company.id}/jobs`, {
          token: owner.token,
          body: {
            title: 'Backend Engineer',
            description: 'Work on APIs.',
            remote_type: 'hybrid',
            employment_type: 'contract',
            apply_email: 'Jobs@Acme.example',
            salary: { min: 90000, max: 120000, currency: 'usd' },
            tags: ['Node', 'node', ' API '],
            status: 'published',
          },
        });
        expect(res.status).toBe(201);
        expect(res.body.status).toBe('published');
        expect(res.body.company.id).toBe(company.id);
        expect(res.body.company.name).toBe('Acme Remote');
        expect(res.body.salary).toEqual({ min: 90000, max: 120000, currency: 'USD', period: 'year' });
        expect(res.body.apply_email).toBe('jobs@acme.example');
        expect(res.body.apply_url).toBeNull();
        expect(res.body.location_restriction).toBe('worldwide');
        expect(res.body.tags).toEqual(['node', 'api']);
        expect(res.body.expires_at).toBe(new Date(clock().getTime() + 30 * DAY_MS).toISOString());
        expect(res.body.published_at).toBe(clock().toISOString());

        const list = await server.request('GET', '/v1/jobs');
        expect(list.body.pagination.total).toBe(1);
        expect(list.body.data[0].id).toBe(res.body.id);

        const byId = await server.request('GET', `/v1/jobs/${res.body.id}`);
        expect(byId.status).toBe(200);
        expect(byId.body.id).toBe(res.body.id);
      },
      { clock },
    );
  });

  it('accepts a custom future expiry and lets drafts stay private', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const owner = await registerUser(server, 'owner@example.com');
        const outsider = await registerUser(server, 'outsider@example.com');
        const company = await createCompany(server, owner.token);
        const expires = new Date(clock().getTime() + 5 * DAY_MS).toISOString();
        const published = await createJob(server, owner.token, company.id, { expires_at: expires });
        expect(published.expires_at).toBe(expires);

        const draft = await createJob(server, owner.token, company.id, { title: 'Secret Draft', status: 'draft' });
        expect(draft.status).toBe('draft');
        expect(draft.published_at).toBeNull();
        expect(draft.expires_at).toBeNull();

        const list = await server.request('GET', '/v1/jobs');
        expect(list.body.data.map((j: { id: string }) => j.id)).toEqual([published.id]);

        expect((await server.request('GET', `/v1/jobs/${draft.id}`)).status).toBe(404);
        expect((await server.request('GET', `/v1/jobs/${draft.id}`, { token: outsider.token })).status).toBe(404);
        const asMember = await server.request('GET', `/v1/jobs/${draft.id}`, { token: owner.token });
        expect(asMember.status).toBe(200);
        expect(asMember.body.status).toBe('draft');
      },
      { clock },
    );
  });

  it('validates required fields, remote type, apply target, salary and expiry', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const company = await createCompany(server, owner.token);

      const empty = await server.request('POST', `/v1/companies/${company.id}/jobs`, { token: owner.token, body: {} });
      expect(empty.status).toBe(422);
      const paths = empty.body.errors.map((e: { path: string }) => e.path);
      expect(paths).toEqual(expect.arrayContaining(['title', 'description', 'remote_type', 'employment_type', 'apply_url']));

      const onsite = await server.request('POST', `/v1/companies/${company.id}/jobs`, {
        token: owner.token,
        body: {
          title: 'T',
          description: 'D',
          remote_type: 'onsite',
          employment_type: 'full_time',
          apply_url: 'https://acme.example/apply',
        },
      });
      expect(onsite.status).toBe(422);
      expect(onsite.body.errors.map((e: { path: string }) => e.path)).toContain('remote_type');

      const badSalary = await server.request('POST', `/v1/companies/${company.id}/jobs`, {
        token: owner.token,
        body: {
          title: 'T',
          description: 'D',
          remote_type: 'fully_remote',
          employment_type: 'full_time',
          apply_url: 'https://acme.example/apply',
          salary: { min: 100, max: 50 },
        },
      });
      expect(badSalary.status).toBe(422);
      expect(badSalary.body.errors.map((e: { path: string }) => e.path)).toEqual(
        expect.arrayContaining(['salary', 'salary.currency']),
      );

      const badUrl = await server.request('POST', `/v1/companies/${company.id}/jobs`, {
        token: owner.token,
        body: {
          title: 'T',
          description: 'D',
          remote_type: 'fully_remote',
          employment_type: 'full_time',
          apply_url: 'ftp://acme.example/apply',
          expires_at: '2020-01-01T00:00:00.000Z',
        },
      });
      expect(badUrl.status).toBe(422);
      expect(badUrl.body.errors.map((e: { path: string }) => e.path)).toEqual(
        expect.arrayContaining(['apply_url', 'expires_at']),
      );
    });
  });

  it('enforces company membership for create, edit, publish, close and management listing', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const member = await registerUser(server, 'member@example.com');
      const outsider = await registerUser(server, 'outsider@example.com');
      const company = await createCompany(server, owner.token);
      await server.request('POST', `/v1/companies/${company.id}/members`, {
        token: owner.token,
        body: { email: member.email },
      });

      const body = {
        title: 'Eng',
        description: 'Desc',
        remote_type: 'fully_remote',
        employment_type: 'full_time',
        apply_url: 'https://acme.example/apply',
      };
      expect((await server.request('POST', `/v1/companies/${company.id}/jobs`, { token: outsider.token, body })).status).toBe(
        403,
      );
      expect((await server.request('POST', `/v1/companies/${company.id}/jobs`, { body })).status).toBe(401);

      const job = await createJob(server, member.token, company.id);
      for (const check of [
        await server.request('PATCH', `/v1/jobs/${job.id}`, { token: outsider.token, body: { title: 'Hacked' } }),
        await server.request('POST', `/v1/jobs/${job.id}/close`, { token: outsider.token }),
        await server.request('GET', `/v1/companies/${company.id}/manage/jobs`, { token: outsider.token }),
      ]) {
        expect(check.status).toBe(403);
      }
      expect((await server.request('GET', `/v1/companies/${company.id}/manage/jobs`)).status).toBe(401);
    });
  });

  it('edits a job, bumps updated_at and enforces merged validation', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const owner = await registerUser(server, 'owner@example.com');
        const company = await createCompany(server, owner.token);
        const job = await createJob(server, owner.token, company.id, { apply_email: 'jobs@acme.example' });

        clock.advance(60_000);
        const patched = await server.request('PATCH', `/v1/jobs/${job.id}`, {
          token: owner.token,
          body: { title: 'Staff Engineer', apply_url: null, salary: { min: 1000, currency: 'eur', period: 'month' } },
        });
        expect(patched.status).toBe(200);
        expect(patched.body.title).toBe('Staff Engineer');
        expect(patched.body.apply_url).toBeNull();
        expect(patched.body.apply_email).toBe('jobs@acme.example');
        expect(patched.body.salary).toEqual({ min: 1000, max: null, currency: 'EUR', period: 'month' });
        expect(patched.body.updated_at).toBe(clock().toISOString());
        expect(patched.body.created_at).toBe(job.created_at);

        const noTarget = await server.request('PATCH', `/v1/jobs/${job.id}`, {
          token: owner.token,
          body: { apply_email: null },
        });
        expect(noTarget.status).toBe(422);

        const statusPatch = await server.request('PATCH', `/v1/jobs/${job.id}`, {
          token: owner.token,
          body: { status: 'closed' },
        });
        expect(statusPatch.status).toBe(422);

        const clearSalary = await server.request('PATCH', `/v1/jobs/${job.id}`, {
          token: owner.token,
          body: { salary: null, apply_url: 'https://acme.example/again' },
        });
        expect(clearSalary.status).toBe(200);
        expect(clearSalary.body.salary).toBeNull();
        expect(clearSalary.body.apply_url).toBe('https://acme.example/again');
      },
      { clock },
    );
  });

  it('publishes drafts, closes jobs early and manages all statuses', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const company = await createCompany(server, owner.token);
      const draft = await createJob(server, owner.token, company.id, { title: 'Draft', status: 'draft' });

      expect((await server.request('POST', `/v1/jobs/${draft.id}/close`, { token: owner.token })).status).toBe(409);

      const published = await server.request('POST', `/v1/jobs/${draft.id}/publish`, { token: owner.token });
      expect(published.status).toBe(200);
      expect(published.body.status).toBe('published');
      expect(published.body.published_at).toBe(server.clock().toISOString());
      expect(published.body.expires_at).toBeTruthy();

      expect((await server.request('POST', `/v1/jobs/${draft.id}/publish`, { token: owner.token })).status).toBe(409);

      const closed = await server.request('POST', `/v1/jobs/${draft.id}/close`, { token: owner.token });
      expect(closed.status).toBe(200);
      expect(closed.body.status).toBe('closed');

      expect((await server.request('POST', `/v1/jobs/${draft.id}/close`, { token: owner.token })).status).toBe(409);
      expect((await server.request('POST', `/v1/jobs/${draft.id}/publish`, { token: owner.token })).status).toBe(409);

      // Closed jobs remain retrievable by ID but are out of default discovery.
      const byId = await server.request('GET', `/v1/jobs/${draft.id}`);
      expect(byId.status).toBe(200);
      expect(byId.body.status).toBe('closed');
      expect((await server.request('GET', '/v1/jobs')).body.pagination.total).toBe(0);

      const manage = await server.request('GET', `/v1/companies/${company.id}/manage/jobs`, { token: owner.token });
      expect(manage.status).toBe(200);
      expect(manage.body.data.map((j: { status: string }) => j.status)).toEqual(['closed']);
    });
  });

  it('expires jobs after 30 days and revives them when expiry is extended or republished', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const owner = await registerUser(server, 'owner@example.com');
        const company = await createCompany(server, owner.token);
        const job = await createJob(server, owner.token, company.id);

        clock.advance(30 * DAY_MS + 1000);
        const expired = await server.request('GET', `/v1/jobs/${job.id}`);
        expect(expired.status).toBe(200);
        expect(expired.body.status).toBe('expired');
        expect((await server.request('GET', '/v1/jobs')).body.pagination.total).toBe(0);
        expect(
          (await server.request('GET', `/v1/companies/${company.id}/jobs`)).body.data,
        ).toEqual([]);

        // Access tokens are short-lived; sign in again after the clock jump.
        const relogin = async () => {
          const res = await server.request('POST', '/v1/auth/login', {
            body: { email: owner.email, password: owner.password },
          });
          expect(res.status).toBe(200);
          return res.body.tokens.access_token as string;
        };

        // Extending expiry into the future revives it.
        const future = new Date(clock().getTime() + 10 * DAY_MS).toISOString();
        const revived = await server.request('PATCH', `/v1/jobs/${job.id}`, {
          token: await relogin(),
          body: { expires_at: future },
        });
        expect(revived.status).toBe(200);
        expect(revived.body.status).toBe('published');
        expect((await server.request('GET', '/v1/jobs')).body.pagination.total).toBe(1);

        // Let it expire again, then republish via action: expiry resets to now + 30d.
        clock.advance(11 * DAY_MS);
        expect((await server.request('GET', `/v1/jobs/${job.id}`)).body.status).toBe('expired');
        const republished = await server.request('POST', `/v1/jobs/${job.id}/publish`, { token: await relogin() });
        expect(republished.status).toBe(200);
        expect(republished.body.status).toBe('published');
        expect(republished.body.expires_at).toBe(new Date(clock().getTime() + 30 * DAY_MS).toISOString());
        expect(republished.body.published_at).toBe(job.published_at);
      },
      { clock },
    );
  });
});
