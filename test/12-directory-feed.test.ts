import { describe, expect, it } from 'vitest';
import {
  createClock,
  createCompany,
  createJob,
  makeAdmin,
  registerUser,
  withServer,
} from './harness.js';

describe('company directory', () => {
  it('lists only Companies with live Jobs, sorts, searches, and paginates', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const other = await registerUser(server, 'other@example.com');
      const acme = await createCompany(server, owner.token, 'Acme 100% Remote');
      const beta = await createCompany(server, other.token, 'Beta_Works');
      const silent = await createCompany(server, other.token, 'Silent Co');

      await createJob(server, owner.token, acme.id, { title: 'Acme One' });
      await createJob(server, owner.token, acme.id, { title: 'Acme Two' });
      await createJob(server, owner.token, acme.id, { title: 'Acme Draft', status: 'draft' });
      await createJob(server, other.token, beta.id, { title: 'Beta One' });
      await createJob(server, other.token, silent.id, { title: 'Silent Draft', status: 'draft' });

      const all = await server.request('GET', '/v1/companies');
      expect(all.status).toBe(200);
      expect(all.body.pagination).toEqual({ total: 2, limit: 20, offset: 0 });
      expect(all.body.data.map((c: { name: string }) => c.name)).toEqual(['Acme 100% Remote', 'Beta_Works']);
      expect(all.body.data[0].live_job_count).toBe(2);
      expect(all.body.data[1].live_job_count).toBe(1);

      const byName = await server.request('GET', '/v1/companies?sort=name');
      expect(byName.body.data.map((c: { name: string }) => c.name)).toEqual(['Acme 100% Remote', 'Beta_Works']);

      const wildcard = await server.request('GET', '/v1/companies?q=%25');
      expect(wildcard.body.data.map((c: { name: string }) => c.name)).toEqual(['Acme 100% Remote']);
      const underscore = await server.request('GET', '/v1/companies?q=_');
      expect(underscore.body.data.map((c: { name: string }) => c.name)).toEqual(['Beta_Works']);
      const search = await server.request('GET', '/v1/companies?q=beta');
      expect(search.body.data.map((c: { name: string }) => c.name)).toEqual(['Beta_Works']);

      const paged = await server.request('GET', '/v1/companies?limit=1&offset=1&sort=name');
      expect(paged.body.data.map((c: { name: string }) => c.name)).toEqual(['Beta_Works']);
      expect(paged.body.pagination).toEqual({ total: 2, limit: 1, offset: 1 });

      const bad = await server.request('GET', '/v1/companies?sort=weird');
      expect(bad.status).toBe(422);
      expect((await server.request('GET', '/v1/companies?limit=500')).status).toBe(422);

      // A suspended member's Company disappears from the directory.
      const admin = await registerUser(server, 'admin@example.com');
      await makeAdmin(server, admin);
      await server.request('POST', `/v1/admin/users/${other.id}/suspend`, { token: admin.token });
      const afterSuspend = await server.request('GET', '/v1/companies');
      expect(afterSuspend.body.data.map((c: { name: string }) => c.name)).toEqual(['Acme 100% Remote']);
    });
  });
});

describe('job feed', () => {
  it('returns RSS 2.0 with escaped content, filters and cache headers', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const owner = await registerUser(server, 'owner@example.com');
        const company = await createCompany(server, owner.token, 'Acme & <Sons>');
        await createJob(server, owner.token, company.id, {
          title: 'Rust <Engineer> & Friends',
          description: 'A '.repeat(300) + 'role with <tags> & ampersands.',
          tags: ['rust', 'systems'],
          salary: { min: 100000, max: 150000, currency: 'USD' },
          location_restriction: 'EU only',
        });
        clock.advance(1000);
        await createJob(server, owner.token, company.id, {
          title: 'Frontend Developer',
          description: 'React and TypeScript.',
          tags: ['react'],
          remote_type: 'hybrid',
          employment_type: 'contract',
        });

        const feed = await server.request('GET', '/v1/jobs/feed');
        expect(feed.status).toBe(200);
        expect(feed.headers.get('content-type')).toContain('application/rss+xml');
        expect(feed.headers.get('cache-control')).toBe('public, max-age=300');
        expect(feed.text).toContain('<?xml version="1.0" encoding="UTF-8"?>');
        expect(feed.text).toContain('<rss version="2.0">');
        expect(feed.text).toContain('<title>openremote Jobs</title>');
        expect(feed.text).toContain('<link>https://jobs.example/</link>');
        expect(feed.text).toContain('<description>Latest remote Jobs</description>');
        expect(feed.text).toContain('<title>Frontend Developer</title>');
        expect(feed.text).toContain('Rust &lt;Engineer&gt; &amp; Friends');
        expect(feed.text).toContain('Acme &amp; &lt;Sons&gt;');
        expect(feed.text).toContain('<category>rust</category>');
        expect(feed.text).toContain('<category>react</category>');
        expect(feed.text).toContain('Salary: USD 100000 - 150000 per year');
        expect(feed.text).toContain('Location: EU only');
        expect(feed.text).toContain('…');
        expect(feed.text).toContain('<lastBuildDate>');
        expect(feed.text).not.toContain('<![CDATA[');
        const itemCount = (feed.text.match(/<item>/g) ?? []).length;
        expect(itemCount).toBe(2);

        // Newest ordering: Frontend Developer first.
        expect(feed.text.indexOf('Frontend Developer')).toBeLessThan(feed.text.indexOf('Rust &lt;Engineer'));

        const filtered = await server.request('GET', '/v1/jobs/feed?remote_type=hybrid&tags=react');
        expect(filtered.status).toBe(200);
        expect((filtered.text.match(/<item>/g) ?? []).length).toBe(1);
        expect(filtered.text).toContain('<title>Frontend Developer</title>');
        expect(filtered.text).toContain(
          'https://jobs.example/?remote_type=hybrid&amp;tags=react',
        );

        const limited = await server.request('GET', '/v1/jobs/feed?limit=1&offset=1');
        expect((limited.text.match(/<item>/g) ?? []).length).toBe(1);
        expect(limited.text).toContain('<title>Rust &lt;Engineer&gt; &amp; Friends</title>');

        const empty = await server.request('GET', '/v1/jobs/feed?q=zzzznotfound');
        expect(empty.status).toBe(200);
        expect(empty.text).toContain('<rss version="2.0">');
        expect(empty.text).not.toContain('<item>');

        const bad = await server.request('GET', '/v1/jobs/feed?sort=relevance');
        expect(bad.status).toBe(422);
        expect(bad.headers.get('content-type')).toContain('application/problem+json');
        expect(bad.body.errors[0].path).toBe('sort');
      },
      { clock, env: { APP_URL: 'https://jobs.example', ANALYTICS_SECRET: 'test-secret' } },
    );
  });
});
