import { describe, expect, it } from 'vitest';
import {
  createClock,
  createCompany,
  createJob,
  loginUser,
  makeAdmin,
  registerUser,
  withServer,
} from './harness.js';

const DAY = 86_400_000;

describe('featured jobs', () => {
  it('features a live job for the configured window and enforces the company cap', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const owner = await registerUser(server, 'owner@example.com');
        const outsider = await registerUser(server, 'outsider@example.com');
        const company = await createCompany(server, owner.token, 'Acme');
        const job = await createJob(server, owner.token, company.id, { title: 'First Job' });
        const second = await createJob(server, owner.token, company.id, { title: 'Second Job' });
        const draft = await createJob(server, owner.token, company.id, { title: 'Draft Job', status: 'draft' });

        expect(job.featured).toBe(false);
        expect(job.featured_until).toBeNull();

        // Not writable through create.
        const preFeatured = await createJob(server, owner.token, company.id, {
          title: 'Sneaky',
          featured: true,
          featured_until: new Date(clock().getTime() + DAY).toISOString(),
        });
        expect(preFeatured.featured).toBe(false);
        expect(preFeatured.featured_until).toBeNull();

        expect((await server.request('POST', `/v1/jobs/${job.id}/feature`, { token: outsider.token })).status).toBe(403);
        expect((await server.request('POST', `/v1/jobs/${draft.id}/feature`, { token: owner.token })).status).toBe(409);

        const featured = await server.request('POST', `/v1/jobs/${job.id}/feature`, { token: owner.token });
        expect(featured.status).toBe(200);
        expect(featured.body.featured).toBe(true);
        expect(featured.body.featured_until).toBe(new Date(clock().getTime() + 3 * DAY).toISOString());

        const already = await server.request('POST', `/v1/jobs/${job.id}/feature`, { token: owner.token });
        expect(already.status).toBe(409);

        const cap = await server.request('POST', `/v1/jobs/${second.id}/feature`, { token: owner.token });
        expect(cap.status).toBe(409);

        // Not writable through update.
        const patched = await server.request('PATCH', `/v1/jobs/${second.id}`, {
          token: owner.token,
          body: { title: 'Second Job Updated', featured: true },
        });
        expect(patched.status).toBe(200);
        expect(patched.body.featured).toBe(false);
        expect(patched.body.featured_until).toBeNull();

        // Paused featured Job still consumes the Company slot until unfeatured.
        const closed = await server.request('POST', `/v1/jobs/${job.id}/close`, { token: owner.token });
        expect(closed.body.status).toBe('closed');
        expect(closed.body.featured).toBe(false);
        expect(closed.body.featured_until).not.toBeNull();
        expect((await server.request('POST', `/v1/jobs/${second.id}/feature`, { token: owner.token })).status).toBe(409);

        const unfeatured = await server.request('POST', `/v1/jobs/${job.id}/unfeature`, { token: owner.token });
        expect(unfeatured.status).toBe(200);
        expect(unfeatured.body.featured_until).toBeNull();
        // Idempotent.
        expect((await server.request('POST', `/v1/jobs/${job.id}/unfeature`, { token: owner.token })).status).toBe(200);

        const nowFeatured = await server.request('POST', `/v1/jobs/${second.id}/feature`, { token: owner.token });
        expect(nowFeatured.status).toBe(200);
        expect(nowFeatured.body.featured).toBe(true);
      },
      { clock, env: { FEATURED_JOB_TTL_DAYS: '3' } },
    );
  });

  it('orders featured jobs first only for newest discovery, badges and pauses under moderation', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const owner = await registerUser(server, 'owner@example.com');
        const other = await registerUser(server, 'other@example.com');
        const admin = await registerUser(server, 'admin@example.com');
        await makeAdmin(server, admin);
        const company = await createCompany(server, owner.token, 'Acme');
        const otherCompany = await createCompany(server, other.token, 'Other');

        const old = await createJob(server, owner.token, company.id, {
          title: 'Old Featured Rust Role',
          description: 'Rust and systems.',
          tags: ['rust'],
        });
        clock.advance(1000);
        const fresh = await createJob(server, owner.token, company.id, {
          title: 'Fresh Rust Role',
          description: 'Rust and more.',
          tags: ['rust'],
        });

        await server.request('POST', `/v1/jobs/${old.id}/feature`, { token: owner.token });

        const newest = await server.request('GET', '/v1/jobs');
        expect(newest.body.data.map((j: { id: string }) => j.id)).toEqual([old.id, fresh.id]);
        expect(newest.body.data[0].featured).toBe(true);
        expect(newest.body.data[1].featured).toBe(false);

        const relevance = await server.request('GET', '/v1/jobs?q=rust&sort=relevance');
        expect(relevance.status).toBe(200);
        expect(relevance.body.data[0].id).toBe(fresh.id);

        const companyJobs = await server.request('GET', `/v1/companies/${company.id}/jobs`);
        expect(companyJobs.body.data[0].id).toBe(fresh.id);

        const detail = await server.request('GET', `/v1/jobs/${old.id}`);
        expect(detail.body.featured).toBe(true);

        const feed = await server.request('GET', '/v1/jobs/feed');
        expect(feed.text.indexOf('Old Featured Rust Role')).toBeLessThan(feed.text.indexOf('Fresh Rust Role'));

        // Admin hide pauses featured but keeps the window.
        const hidden = await server.request('POST', `/v1/admin/jobs/${old.id}/hide`, { token: admin.token });
        expect(hidden.body.status).toBe('hidden');
        expect(hidden.body.featured).toBe(false);
        expect(hidden.body.featured_until).not.toBeNull();

        expect((await server.request('POST', `/v1/jobs/${old.id}/unfeature`, { token: owner.token })).status).toBe(404);
        expect((await server.request('POST', `/v1/jobs/${old.id}/feature`, { token: owner.token })).status).toBe(404);

        const restored = await server.request('POST', `/v1/admin/jobs/${old.id}/restore`, { token: admin.token });
        expect(restored.body.status).toBe('published');
        expect(restored.body.featured).toBe(true);
        expect((await server.request('GET', '/v1/jobs')).body.data[0].id).toBe(old.id);

        // Once the window passes, the job is no longer featured and the company can feature another.
        clock.advance(7 * DAY + 1000);
        const afterWindow = await server.request('GET', '/v1/jobs');
        expect(afterWindow.body.data[0].featured).toBe(false);
        const freshOwner = await loginUser(server, owner.email);
        const another = await server.request('POST', `/v1/jobs/${fresh.id}/feature`, {
          token: freshOwner.token,
        });
        expect(another.status).toBe(200);
      },
      { clock, env: { FEATURED_JOB_TTL_DAYS: '7' } },
    );
  });
});
