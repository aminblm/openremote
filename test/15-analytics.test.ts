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
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

function profileBody() {
  return { display_name: 'Visitor', skills: ['TypeScript'] };
}

describe('employer analytics', () => {
  it('records deduplicated first-party events and aggregates a windowed dashboard', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const owner = await registerUser(server, 'owner@example.com');
        const visitor = await registerUser(server, 'visitor@example.com');
        const admin = await registerUser(server, 'admin@example.com');
        await makeAdmin(server, admin);
        const company = await createCompany(server, owner.token, 'Acme');
        const job1 = await createJob(server, owner.token, company.id, {
          title: 'Alpha Role',
          accepts_applications: true,
        });
        const job2 = await createJob(server, owner.token, company.id, { title: 'Beta Role' });
        const draft = await createJob(server, owner.token, company.id, { title: 'Draft Role', status: 'draft' });

        const view = (jobId: string, ua: string, token?: string) =>
          server.request('POST', `/v1/jobs/${jobId}/view`, {
            headers: { 'user-agent': ua },
            token,
            body: { ignored: true },
          });
        const click = (jobId: string, ua: string) =>
          server.request('POST', `/v1/jobs/${jobId}/apply-click`, { headers: { 'user-agent': ua } });

        // Same visitor twice in a day counts once; different visitors count separately.
        const first = await view(job1.id, 'visitor-a');
        expect(first.status).toBe(204);
        expect(first.headers.get('set-cookie')).toBeNull();
        await view(job1.id, 'visitor-a');
        await view(job1.id, 'visitor-b');
        await view(job2.id, 'visitor-a');
        await click(job1.id, 'visitor-a');
        await click(job1.id, 'visitor-a');
        // Members of the owning Company are excluded.
        await view(job1.id, 'owner-agent', owner.token);
        // Authenticated non-members are counted.
        await view(draft.id, 'visitor-a');
        await view(job1.id, 'visitor-user', visitor.token);
        // Unknown / malformed / non-live events.
        expect((await view(UNKNOWN_ID, 'visitor-a')).status).toBe(204);
        expect((await view('not-a-uuid', 'visitor-a')).status).toBe(404);
        expect((await view(draft.id, 'visitor-c')).status).toBe(204);
        expect((await click(UNKNOWN_ID, 'visitor-a')).status).toBe(204);

        // Next UTC day: the same visitor counts again.
        clock.advance(DAY);
        const freshVisitor = await loginUser(server, visitor.email);
        const freshOwner = await loginUser(server, owner.email);
        const freshAdmin = await loginUser(server, admin.email);
        await view(job1.id, 'visitor-a');

        // Application made and withdrawn still counts; save is current state.
        await server.request('PUT', '/v1/me/candidate-profile', { token: freshVisitor.token, body: profileBody() });
        const applied = await server.request('POST', `/v1/jobs/${job1.id}/applications`, {
          token: freshVisitor.token,
          body: { cover_letter: 'Hi' },
        });
        expect(applied.status).toBe(201);
        await server.request('POST', `/v1/applications/${applied.body.id}/withdraw`, { token: freshVisitor.token });
        await server.request('PUT', `/v1/me/saved-jobs/${job1.id}`, { token: freshVisitor.token });

        // Access control and validation.
        expect((await server.request('GET', `/v1/companies/${company.id}/analytics`)).status).toBe(401);
        expect(
          (await server.request('GET', `/v1/companies/${company.id}/analytics`, { token: freshVisitor.token })).status,
        ).toBe(403);
        const stranger = await registerUser(server, 'stranger@example.com');
        expect(
          (await server.request('GET', `/v1/companies/${UNKNOWN_ID}/analytics`, { token: stranger.token })).status,
        ).toBe(404);
        expect(
          (await server.request('GET', `/v1/companies/${company.id}/analytics?days=14`, { token: freshOwner.token }))
            .status,
        ).toBe(422);

        const analytics = await server.request('GET', `/v1/companies/${company.id}/analytics`, {
          token: freshOwner.token,
        });
        expect(analytics.status).toBe(200);
        expect(analytics.body.days).toBe(30);
        expect(analytics.body.series).toHaveLength(30);
        expect(analytics.body.series[29].date).toBe('2026-01-16');
        expect(analytics.body.series[28].date).toBe('2026-01-15');
        // Day 15: job1 views by visitor-a, visitor-b, visitor-user = 3; day 16: visitor-a = 1.
        expect(analytics.body.series[28]).toEqual({
          date: '2026-01-15',
          views: 4,
          apply_clicks: 1,
          applications: 0,
        });
        expect(analytics.body.series[29]).toEqual({
          date: '2026-01-16',
          views: 1,
          apply_clicks: 0,
          applications: 1,
        });
        expect(analytics.body.totals).toEqual({ views: 5, apply_clicks: 1, applications: 1, saves: 1 });
        expect(analytics.body.jobs).toEqual([
          {
            job_id: job1.id,
            title: 'Alpha Role',
            status: 'published',
            views: 4,
            apply_clicks: 1,
            applications: 1,
            saves: 1,
          },
          {
            job_id: job2.id,
            title: 'Beta Role',
            status: 'published',
            views: 1,
            apply_clicks: 0,
            applications: 0,
            saves: 0,
          },
          {
            job_id: draft.id,
            title: 'Draft Role',
            status: 'draft',
            views: 0,
            apply_clicks: 0,
            applications: 0,
            saves: 0,
          },
        ]);

        const week = await server.request('GET', `/v1/companies/${company.id}/analytics?days=7`, {
          token: freshOwner.token,
        });
        expect(week.body.days).toBe(7);
        expect(week.body.series).toHaveLength(7);
        expect(week.body.totals.views).toBe(5);
        const quarter = await server.request('GET', `/v1/companies/${company.id}/analytics?days=90`, {
          token: freshOwner.token,
        });
        expect(quarter.body.series).toHaveLength(90);

        // Hidden Jobs and their events are excluded from rows, totals and series.
        await server.request('POST', `/v1/admin/jobs/${job2.id}/hide`, { token: freshAdmin.token });
        const afterHide = await server.request('GET', `/v1/companies/${company.id}/analytics?days=7`, {
          token: freshOwner.token,
        });
        expect(afterHide.body.totals).toEqual({ views: 4, apply_clicks: 1, applications: 1, saves: 1 });
        expect(afterHide.body.series[5].views).toBe(3);
        expect(afterHide.body.jobs.map((j: { job_id: string }) => j.job_id)).toEqual([job1.id, draft.id]);
        expect((await view(job2.id, 'visitor-z')).status).toBe(204);
        const stillHidden = await server.request('GET', `/v1/companies/${company.id}/analytics?days=7`, {
          token: freshOwner.token,
        });
        expect(stillHidden.body.totals.views).toBe(4);
      },
      { clock, env: { ANALYTICS_SECRET: 'fixed-test-secret' } },
    );
  });

  it('purges events older than 90 days opportunistically', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const owner = await registerUser(server, 'owner@example.com');
        const company = await createCompany(server, owner.token, 'Acme');
        const job = await createJob(server, owner.token, company.id, {
          title: 'Role',
          expires_at: '2027-01-01T00:00:00.000Z',
        });

        await server.request('POST', `/v1/jobs/${job.id}/view`, { headers: { 'user-agent': 'old' } });
        let rows = await server.pool.query('SELECT COUNT(*)::int AS count FROM job_events');
        expect(rows.rows[0].count).toBe(1);

        clock.advance(91 * DAY);
        await server.request('POST', `/v1/jobs/${job.id}/view`, { headers: { 'user-agent': 'new' } });
        rows = await server.pool.query("SELECT COUNT(*)::int AS count FROM job_events WHERE day = '2026-01-15'");
        expect(rows.rows[0].count).toBe(0);
        const total = await server.pool.query('SELECT COUNT(*)::int AS count FROM job_events');
        expect(total.rows[0].count).toBe(1);
      },
      { clock },
    );
  });
});
