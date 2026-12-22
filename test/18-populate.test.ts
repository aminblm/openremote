import { describe, expect, it } from 'vitest';
import { htmlToText, parsePopulateSource, parseSalaryString } from '../src/populate.js';
import { createCompany, makeAdmin, registerUser, withServer } from './harness.js';

interface SourceJobOverrides {
  id?: number;
  url?: string;
  title?: string;
  company_name?: string;
  company_logo?: string;
  category?: string;
  tags?: string[];
  job_type?: string;
  publication_date?: string;
  candidate_required_location?: string;
  salary?: string;
  description?: string;
  [key: string]: unknown;
}

function sourceJob(overrides: SourceJobOverrides = {}): Record<string, unknown> {
  return {
    id: 1,
    url: 'https://remotive.com/remote-jobs/software-development/senior-typescript-engineer-1',
    title: 'Senior TypeScript Engineer',
    company_name: 'Acme Remote',
    company_logo: 'https://remotive.com/job/1/logo',
    category: 'Software Development',
    tags: ['TypeScript', 'PostgreSQL', 'typescript'],
    job_type: 'full_time',
    publication_date: '2026-01-14T10:00:00',
    candidate_required_location: 'Worldwide',
    salary: '$120k - $160k',
    description: '<p>Build <strong>remote</strong> hiring tools &amp; APIs.</p><ul><li>TypeScript</li></ul>',
    ...overrides,
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function fixedFetch(payload: unknown, onCall?: (input: RequestInfo | URL, init?: RequestInit) => void): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    onCall?.(input, init);
    return jsonResponse(payload);
  }) as typeof fetch;
}

describe('populate endpoint', () => {
  it('requires an Admin and imports the newest remote software engineering listings as live Jobs', async () => {
    const jobs = [sourceJob()];
    let calledUrl = '';
    let accept = '';
    const fetchImpl = fixedFetch({ jobs }, (input, init) => {
      calledUrl = String(input);
      accept = new Headers(init?.headers).get('accept') ?? '';
    });
    await withServer(
      async (server) => {
        const admin = await registerUser(server, 'admin@example.com');
        const regular = await registerUser(server, 'regular@example.com');
        await makeAdmin(server, admin);

        const anonymous = await server.request('POST', '/v1/populate');
        expect(anonymous.status).toBe(401);
        const forbidden = await server.request('POST', '/v1/populate', { token: regular.token });
        expect(forbidden.status).toBe(403);

        const res = await server.request('POST', '/v1/populate', { token: admin.token });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({
          fetched: 1,
          companies_created: 1,
          jobs_created: 1,
          skipped: 0,
        });
        expect(calledUrl).toBe('https://feed.example/jobs.json');
        expect(accept).toBe('application/json');

        const list = await server.request('GET', '/v1/jobs');
        expect(list.status).toBe(200);
        expect(list.body.data).toHaveLength(1);
        const job = list.body.data[0];
        expect(job).toMatchObject({
          title: 'Senior TypeScript Engineer',
          description: 'Build remote hiring tools & APIs.\nTypeScript',
          remote_type: 'fully_remote',
          employment_type: 'full_time',
          apply_url: 'https://remotive.com/remote-jobs/software-development/senior-typescript-engineer-1',
          apply_email: null,
          accepts_applications: false,
          location_restriction: 'Worldwide',
          salary: { min: 120000, max: 160000, currency: 'USD', period: 'year' },
          seniority: null,
          tags: ['typescript', 'postgresql'],
          status: 'published',
          published_at: '2026-01-14T10:00:00.000Z',
          expires_at: '2026-02-14T12:00:00.000Z',
          company: {
            name: 'Acme Remote',
            website: null,
            logo_url: 'https://remotive.com/job/1/logo',
          },
        });
        expect(job.featured).toBe(false);

        const membership = await server.pool.query(
          'SELECT role FROM company_members WHERE company_id = $1 AND user_id = $2',
          [job.company_id, admin.id],
        );
        expect(membership.rows).toEqual([{ role: 'owner' }]);
      },
      {
        env: { POPULATE_SOURCE_URLS: 'https://feed.example/jobs.json' },
        fetchImpl,
      },
    );
  });

  it('fetches every configured source and aggregates results across them', async () => {
    const jobsByUrl: Record<string, Record<string, unknown>[]> = {
      'https://a.example/feed.json': [
        sourceJob({
          id: 1,
          url: 'https://a.example/jobs/1',
          title: 'Engineer One',
          company_name: 'Alpha One',
          publication_date: '2026-01-14T12:00:00',
        }),
        sourceJob({
          id: 2,
          url: 'https://shared.example/jobs/1',
          title: 'Shared Job',
          company_name: 'Shared Co',
          publication_date: '2026-01-14T11:00:00',
        }),
      ],
      'https://b.example/feed.json': [
        sourceJob({
          id: 3,
          url: 'https://b.example/jobs/1',
          title: 'Engineer Two',
          company_name: 'alpha one',
          publication_date: '2026-01-14T10:00:00',
        }),
        sourceJob({
          id: 4,
          url: 'https://shared.example/jobs/1',
          title: 'Duplicate Shared Job',
          company_name: 'Shared Co',
          publication_date: '2026-01-14T09:00:00',
        }),
      ],
    };
    const called: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      called.push(url);
      return jsonResponse({ jobs: jobsByUrl[url] ?? [] });
    }) as typeof fetch;

    await withServer(
      async (server) => {
        const admin = await registerUser(server, 'admin@example.com');
        await makeAdmin(server, admin);

        const res = await server.request('POST', '/v1/populate', { token: admin.token });
        expect(res.status).toBe(200);
        expect(called).toEqual(['https://a.example/feed.json', 'https://b.example/feed.json']);
        expect(res.body).toEqual({
          fetched: 4,
          companies_created: 2,
          jobs_created: 3,
          skipped: 1,
        });

        const list = await server.request('GET', '/v1/jobs?sort=newest&limit=100');
        expect(list.body.data.map((job: { apply_url: string }) => job.apply_url)).toEqual([
          'https://a.example/jobs/1',
          'https://shared.example/jobs/1',
          'https://b.example/jobs/1',
        ]);
      },
      {
        env: { POPULATE_SOURCE_URLS: 'https://a.example/feed.json,https://b.example/feed.json' },
        fetchImpl,
      },
    );
  });

  it('skips malformed, stale, future, non-software and duplicate listings while mapping fields', async () => {
    const longTags = Array.from({ length: 25 }, (_, index) => `Tag ${index}`);
    longTags.push('TYPE', 'tag 1', 'this-tag-is-far-too-long-to-be-accepted-by-openremote');
    const jobs = [
      sourceJob({
        id: 1,
        url: 'https://remotive.com/jobs/part-time',
        title: 'Part-Time Rails Developer',
        company_name: 'Beta Labs',
        job_type: 'part-time',
        publication_date: '2026-01-13T09:00:00',
        candidate_required_location: 'US only',
        salary: '$70 - $90 /hour',
        tags: longTags,
      }),
      sourceJob({
        id: 2,
        url: 'https://remotive.com/jobs/freelance',
        title: 'Freelance Platform Engineer',
        company_name: 'Gamma Works',
        company_logo: '',
        job_type: 'freelance',
        publication_date: '2026-01-14T08:00:00',
        candidate_required_location: '',
        salary: '€50k - €70k/month',
        tags: [],
      }),
      sourceJob({
        id: 3,
        url: 'https://remotive.com/jobs/freelance',
        title: 'Duplicate listing',
        company_name: 'Gamma Works',
        publication_date: '2026-01-12T00:00:00',
      }),
      sourceJob({
        id: 4,
        url: 'https://remotive.com/jobs/non-software',
        title: 'Community Manager',
        company_name: 'Delta',
        category: 'Marketing',
      }),
      sourceJob({
        id: 5,
        url: 'https://remotive.com/jobs/stale',
        publication_date: '2025-12-01T00:00:00',
      }),
      sourceJob({
        id: 6,
        url: 'https://remotive.com/jobs/future',
        publication_date: '2026-01-16T00:00:00',
      }),
      sourceJob({ id: 7, url: 'https://remotive.com/jobs/no-title', title: '   ' }),
      sourceJob({ id: 8, url: 'https://remotive.com/jobs/no-company', company_name: '' }),
      sourceJob({ id: 9, url: 'ftp://remotive.com/jobs/bad-url' }),
      sourceJob({ id: 10, url: 'https://remotive.com/jobs/empty-description', description: '<p>&nbsp;</p>' }),
      sourceJob({ id: 11, url: 'https://remotive.com/jobs/no-description', description: undefined }),
      sourceJob({ id: 12, url: 'https://remotive.com/jobs/bad-date', publication_date: 'yesterday' }),
    ];
    await withServer(
      async (server) => {
        const admin = await registerUser(server, 'admin@example.com');
        await makeAdmin(server, admin);

        const res = await server.request('POST', '/v1/populate', { token: admin.token });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({
          fetched: 12,
          companies_created: 2,
          jobs_created: 2,
          skipped: 10,
        });

        const list = await server.request('GET', '/v1/jobs?sort=newest&limit=100');
        const [freelance, partTime] = list.body.data;
        expect(list.body.data).toHaveLength(2);
        expect(freelance).toMatchObject({
          title: 'Freelance Platform Engineer',
          company: { name: 'Gamma Works', logo_url: null },
          employment_type: 'contract',
          location_restriction: 'worldwide',
          salary: { min: 50000, max: 70000, currency: 'EUR', period: 'month' },
          tags: [],
        });
        expect(partTime).toMatchObject({
          title: 'Part-Time Rails Developer',
          company: { name: 'Beta Labs', logo_url: 'https://remotive.com/job/1/logo' },
          employment_type: 'part_time',
          location_restriction: 'US only',
          salary: { min: 70, max: 90, currency: 'USD', period: 'hour' },
        });
        expect(partTime.tags).toHaveLength(20);
        expect(partTime.tags.slice(0, 3)).toEqual(['tag 0', 'tag 1', 'tag 2']);
        expect(partTime.tags.every((tag: string) => tag.length <= 40)).toBe(true);
      },
      { fetchImpl: fixedFetch({ jobs }) },
    );
  });

  it('is idempotent by listing URL and fills missing existing Company metadata without touching existing Jobs', async () => {
    const jobs = [sourceJob({ company_name: 'ACME REMOTE' })];
    await withServer(
      async (server) => {
        const admin = await registerUser(server, 'admin@example.com');
        await makeAdmin(server, admin);
        const existing = await createCompany(server, admin.token, 'Acme Remote');
        await server.pool.query('UPDATE companies SET website = NULL, logo_url = NULL WHERE id = $1', [
          existing.id,
        ]);

        const first = await server.request('POST', '/v1/populate', { token: admin.token });
        expect(first.status).toBe(200);
        expect(first.body).toEqual({
          fetched: 1,
          companies_created: 0,
          jobs_created: 1,
          skipped: 0,
        });

        const companies = await server.pool.query('SELECT id, website, logo_url FROM companies');
        expect(companies.rows).toHaveLength(1);
        expect(companies.rows[0]).toMatchObject({
          id: existing.id,
          website: null,
          logo_url: 'https://remotive.com/job/1/logo',
        });

        const job = (await server.request('GET', '/v1/jobs')).body.data[0];
        await server.request('PATCH', `/v1/jobs/${job.id}`, {
          token: admin.token,
          body: { title: 'Edited by owner' },
        });
        await server.request('POST', `/v1/admin/jobs/${job.id}/hide`, { token: admin.token });

        const second = await server.request('POST', '/v1/populate', { token: admin.token });
        expect(second.status).toBe(200);
        expect(second.body).toEqual({
          fetched: 1,
          companies_created: 0,
          jobs_created: 0,
          skipped: 1,
        });

        const rows = await server.pool.query('SELECT title, hidden_at, apply_url FROM jobs');
        expect(rows.rows).toHaveLength(1);
        expect(rows.rows[0].title).toBe('Edited by owner');
        expect(rows.rows[0].hidden_at).not.toBeNull();
        expect(rows.rows[0].apply_url).toBe(jobs[0].url);
      },
      { fetchImpl: fixedFetch({ jobs }) },
    );
  });

  it('caps each call at 50 new Jobs and backfills unseen listings on later calls', async () => {
    const base = Date.parse('2026-01-14T12:00:00.000Z');
    const jobs = Array.from({ length: 55 }, (_, index) =>
      sourceJob({
        id: index + 1,
        url: `https://remotive.com/jobs/volume-${index + 1}`,
        title: `Software Engineer ${index + 1}`,
        company_name: 'Volume Co',
        company_logo: '',
        publication_date: new Date(base - index * 60_000).toISOString(),
      }),
    );
    await withServer(
      async (server) => {
        const admin = await registerUser(server, 'admin@example.com');
        await makeAdmin(server, admin);

        const first = await server.request('POST', '/v1/populate', { token: admin.token });
        expect(first.status).toBe(200);
        expect(first.body).toEqual({
          fetched: 55,
          companies_created: 1,
          jobs_created: 50,
          skipped: 5,
        });

        const second = await server.request('POST', '/v1/populate', { token: admin.token });
        expect(second.body).toEqual({
          fetched: 55,
          companies_created: 0,
          jobs_created: 5,
          skipped: 50,
        });

        const third = await server.request('POST', '/v1/populate', { token: admin.token });
        expect(third.body).toEqual({
          fetched: 55,
          companies_created: 0,
          jobs_created: 0,
          skipped: 55,
        });

        const count = await server.pool.query('SELECT COUNT(*)::int AS count FROM jobs');
        expect(count.rows[0].count).toBe(55);
      },
      { fetchImpl: fixedFetch({ jobs }) },
    );
  });

  it('returns 503 and writes nothing when the source cannot be fetched or parsed', async () => {
    let mode: 'network' | 'status' | 'invalid-json' | 'invalid-shape' = 'network';
    const fetchImpl = (async () => {
      switch (mode) {
        case 'network':
          throw new Error('network down');
        case 'status':
          return new Response('unavailable', { status: 502 });
        case 'invalid-json':
          return new Response('{not-json', { status: 200, headers: { 'content-type': 'application/json' } });
        case 'invalid-shape':
          return jsonResponse({ jobs: 'not-an-array' });
      }
    }) as typeof fetch;
    await withServer(
      async (server) => {
        const admin = await registerUser(server, 'admin@example.com');
        await makeAdmin(server, admin);

        for (const nextMode of ['network', 'status', 'invalid-json', 'invalid-shape'] as const) {
          mode = nextMode;
          const res = await server.request('POST', '/v1/populate', { token: admin.token });
          expect(res.status).toBe(503);
          expect(res.body.status).toBe(503);
        }

        const companies = await server.pool.query('SELECT COUNT(*)::int AS count FROM companies');
        const jobs = await server.pool.query('SELECT COUNT(*)::int AS count FROM jobs');
        expect(companies.rows[0].count).toBe(0);
        expect(jobs.rows[0].count).toBe(0);
      },
      { fetchImpl },
    );
  });

  it('returns 503 and writes nothing when any configured source fails', async () => {
    const goodJobs = [sourceJob({ id: 1, url: 'https://good.example/jobs/1' })];
    let badMode: 'status' | 'invalid-json' | 'invalid-shape' = 'status';
    const fetchImpl = (async (input: RequestInfo | URL) => {
      if (String(input) === 'https://good.example/feed.json') return jsonResponse({ jobs: goodJobs });
      switch (badMode) {
        case 'status':
          return new Response('unavailable', { status: 502 });
        case 'invalid-json':
          return new Response('{not-json', { status: 200, headers: { 'content-type': 'application/json' } });
        case 'invalid-shape':
          return jsonResponse({ jobs: 'not-an-array' });
      }
    }) as typeof fetch;

    await withServer(
      async (server) => {
        const admin = await registerUser(server, 'admin@example.com');
        await makeAdmin(server, admin);

        for (const mode of ['status', 'invalid-json', 'invalid-shape'] as const) {
          badMode = mode;
          const res = await server.request('POST', '/v1/populate', { token: admin.token });
          expect(res.status).toBe(503);
          expect(res.body.status).toBe(503);
        }

        const companies = await server.pool.query('SELECT COUNT(*)::int AS count FROM companies');
        const jobs = await server.pool.query('SELECT COUNT(*)::int AS count FROM jobs');
        expect(companies.rows[0].count).toBe(0);
        expect(jobs.rows[0].count).toBe(0);
      },
      {
        env: {
          POPULATE_SOURCE_URLS: 'https://good.example/feed.json,https://bad.example/feed.json',
        },
        fetchImpl,
      },
    );
  });

  it('supports ten configured sources with a combined 50 new Job cap', async () => {
    const base = Date.parse('2026-01-14T12:00:00.000Z');
    const urls = Array.from({ length: 10 }, (_, index) => `https://source-${index + 1}.example/feed.json`);
    const jobsByUrl = new Map<string, Record<string, unknown>[]>();
    urls.forEach((url, sourceIndex) => {
      jobsByUrl.set(
        url,
        Array.from({ length: 6 }, (_, jobIndex) => {
          const n = sourceIndex * 6 + jobIndex;
          return sourceJob({
            id: n + 1,
            url: `https://jobs.example/${n + 1}`,
            title: `Engineer ${n + 1}`,
            company_name: 'Ten Source Co',
            company_logo: '',
            publication_date: new Date(base - n * 60_000).toISOString(),
          });
        }),
      );
    });
    const called: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      called.push(url);
      return jsonResponse({ jobs: jobsByUrl.get(url) ?? [] });
    }) as typeof fetch;

    await withServer(
      async (server) => {
        const admin = await registerUser(server, 'admin@example.com');
        await makeAdmin(server, admin);

        const res = await server.request('POST', '/v1/populate', { token: admin.token });
        expect(res.status).toBe(200);
        expect(called).toEqual(urls);
        expect(res.body).toEqual({
          fetched: 60,
          companies_created: 1,
          jobs_created: 50,
          skipped: 10,
        });

        const count = await server.pool.query('SELECT COUNT(*)::int AS count FROM jobs');
        expect(count.rows[0].count).toBe(50);
      },
      { env: { POPULATE_SOURCE_URLS: urls.join(',') }, fetchImpl },
    );
  });

  it('aggregates sources that return different response shapes', async () => {
    const leverUrl = 'https://api.lever.co/v0/postings/acme?mode=json';
    const rssUrl = 'https://weworkremotely.com/remote-jobs.rss';
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === leverUrl) {
        return jsonResponse([
          {
            text: 'Backend Engineer',
            hostedUrl: 'https://jobs.lever.co/acme/1',
            description: '<p>Build APIs.</p>',
            categories: { commitment: 'Full-time', department: 'Engineering', location: 'Remote' },
            createdAt: Date.parse('2026-01-14T10:00:00Z'),
            workplaceType: 'remote',
          },
        ]);
      }
      return new Response(
        `<rss version="2.0"><channel><item><title>Beta: Data Engineer</title><region>Anywhere</region><category>Data</category><type>Contract</type><description>&lt;p&gt;Pipelines.&lt;/p&gt;</description><pubDate>Wed, 14 Jan 2026 09:00:00 +0000</pubDate><guid>https://weworkremotely.com/jobs/beta-1</guid></item></channel></rss>`,
        { status: 200, headers: { 'content-type': 'application/rss+xml' } },
      );
    }) as typeof fetch;

    await withServer(
      async (server) => {
        const admin = await registerUser(server, 'admin@example.com');
        await makeAdmin(server, admin);

        const res = await server.request('POST', '/v1/populate', { token: admin.token });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ fetched: 2, companies_created: 2, jobs_created: 2, skipped: 0 });

        const list = await server.request('GET', '/v1/jobs?sort=newest&limit=100');
        expect(list.body.data.map((job: { title: string }) => job.title)).toEqual([
          'Backend Engineer',
          'Data Engineer',
        ]);
      },
      { env: { POPULATE_SOURCE_URLS: `${leverUrl},${rssUrl}` }, fetchImpl },
    );
  });
});

describe('populate source adapters', () => {
  const now = new Date('2026-01-15T12:00:00.000Z');

  function parse(sourceUrl: string, payload: unknown) {
    const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
    return parsePopulateSource(sourceUrl, body, now);
  }

  it('parses Lever postings and drops onsite roles', () => {
    const feed = parse('https://api.lever.co/v0/postings/acme?mode=json', [
      {
        text: 'Senior Software Engineer',
        hostedUrl: 'https://jobs.lever.co/acme/123',
        description: '<p>Build <strong>remote</strong> tools.</p>',
        additional: '<p>Benefits.</p>',
        lists: [{ text: 'You will', content: '<li>Ship code.</li>' }],
        categories: {
          commitment: 'Full-time',
          department: 'Engineering',
          team: 'Platform',
          location: 'United States',
          allLocations: ['United States', 'Canada'],
        },
        createdAt: Date.parse('2026-01-14T10:00:00Z'),
        workplaceType: 'remote',
        salaryRange: { min: 120000, max: 160000, currency: 'USD', interval: 'per-year-salary' },
      },
      {
        text: 'Account Executive',
        hostedUrl: 'https://jobs.lever.co/acme/456',
        description: '<p>Sell.</p>',
        categories: { commitment: 'Full-time', department: 'Sales', location: 'New York' },
        createdAt: Date.parse('2026-01-14T09:00:00Z'),
        workplaceType: 'onsite',
      },
    ]);

    expect(feed.fetched).toBe(2);
    expect(feed.jobs).toHaveLength(1);
    expect(feed.jobs[0]).toMatchObject({
      sourceUrl: 'https://jobs.lever.co/acme/123',
      title: 'Senior Software Engineer',
      companyName: 'Acme',
      employmentType: 'full_time',
      locationRestriction: 'United States, Canada',
      salary: { min: 120000, max: 160000, currency: 'USD', period: 'year' },
      tags: ['engineering', 'platform'],
      publishedAt: new Date('2026-01-14T10:00:00Z'),
    });
    expect(feed.jobs[0].description).toContain('Build remote tools.');
    expect(feed.jobs[0].description).toContain('Ship code.');
    expect(feed.jobs[0].description).toContain('Benefits.');
  });

  it('parses Greenhouse boards with escaped HTML content', () => {
    const feed = parse('https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true', {
      jobs: [
        {
          absolute_url: 'https://boards.greenhouse.io/acme/jobs/1',
          title: 'DevOps Engineer',
          company_name: 'Acme',
          content: '&lt;p&gt;Run &amp;amp; scale infra.&lt;/p&gt;',
          location: { name: 'Remote - US' },
          departments: [{ id: 1, name: 'Engineering' }],
          metadata: [{ name: 'Location Type', value: 'Remote' }],
          first_published: '2026-01-14T07:00:00-05:00',
        },
        {
          absolute_url: 'https://boards.greenhouse.io/acme/jobs/2',
          title: 'Accountant',
          company_name: 'Acme',
          content: '&lt;p&gt;Ledgers.&lt;/p&gt;',
          location: { name: 'San Francisco, CA' },
          departments: [{ id: 2, name: 'Finance' }],
          metadata: [],
          first_published: '2026-01-14T07:00:00-05:00',
        },
      ],
    });

    expect(feed.fetched).toBe(2);
    expect(feed.jobs).toHaveLength(1);
    expect(feed.jobs[0]).toMatchObject({
      sourceUrl: 'https://boards.greenhouse.io/acme/jobs/1',
      title: 'DevOps Engineer',
      companyName: 'Acme',
      locationRestriction: 'Remote - US',
      tags: ['engineering'],
      employmentType: 'full_time',
    });
    expect(feed.jobs[0].description).toBe('Run & scale infra.');
  });

  it('parses Ashby job boards', () => {
    const feed = parse('https://api.ashbyhq.com/posting-api/job-board/acme', {
      jobs: [
        {
          title: 'Backend Engineer',
          jobUrl: 'https://jobs.ashbyhq.com/acme/1',
          descriptionHtml: '<p>Build APIs.</p>',
          department: 'Engineering',
          team: 'Core',
          location: 'Remote, Global',
          secondaryLocations: [],
          publishedAt: '2026-01-14T08:00:00.000Z',
          isRemote: true,
          workplaceType: 'Remote',
          employmentType: 'FullTime',
        },
        {
          title: 'Partner Director',
          jobUrl: 'https://jobs.ashbyhq.com/acme/2',
          descriptionHtml: '<p>Partnerships.</p>',
          department: 'Go To Market',
          team: 'Partnerships',
          location: 'Tokyo, Japan',
          publishedAt: '2026-01-14T08:00:00.000Z',
          isRemote: false,
          workplaceType: 'OnSite',
        },
      ],
    });

    expect(feed.fetched).toBe(2);
    expect(feed.jobs).toHaveLength(1);
    expect(feed.jobs[0]).toMatchObject({
      sourceUrl: 'https://jobs.ashbyhq.com/acme/1',
      title: 'Backend Engineer',
      companyName: 'Acme',
      locationRestriction: 'Remote, Global',
      tags: ['engineering', 'core'],
    });
  });

  it('parses Himalayas feeds with epoch dates and structured salaries', () => {
    const feed = parse('https://himalayas.app/jobs/api?limit=20&offset=0', {
      jobs: [
        {
          title: 'Data Engineer',
          companyName: 'Acme',
          applicationLink: 'https://himalayas.app/companies/acme/jobs/1',
          description: '<p>Pipelines.</p>',
          pubDate: Math.floor(Date.parse('2026-01-14T06:00:00Z') / 1000),
          categories: ['Data-Engineer'],
          parentCategories: ['Data Science'],
          locationRestrictions: ['Worldwide'],
          minSalary: 100000,
          maxSalary: 140000,
          currency: 'USD',
          salaryPeriod: 'annual',
          employmentType: 'Full Time',
          companyLogo: 'https://cdn.example/logo.png',
        },
      ],
    });

    expect(feed.jobs).toHaveLength(1);
    expect(feed.jobs[0]).toMatchObject({
      companyName: 'Acme',
      companyLogoUrl: 'https://cdn.example/logo.png',
      salary: { min: 100000, max: 140000, currency: 'USD', period: 'year' },
      tags: ['data-engineer', 'data science'],
    });
  });

  it('parses RemoteOK feeds and ignores their legal notice entry', () => {
    const feed = parse('https://remoteok.com/api', [
      { legal: 'API terms' },
      {
        position: 'Frontend Developer',
        company: 'Acme',
        description: '<p>React.</p>',
        url: 'https://remoteok.com/1',
        date: '2026-01-14T05:00:00+00:00',
        tags: ['frontend', 'react'],
        location: 'Worldwide',
      },
    ]);

    expect(feed.fetched).toBe(1);
    expect(feed.jobs).toHaveLength(1);
    expect(feed.jobs[0]).toMatchObject({
      title: 'Frontend Developer',
      companyName: 'Acme',
      tags: ['frontend', 'react'],
      locationRestriction: 'Worldwide',
    });
  });

  it('parses Jobicy feeds', () => {
    const feed = parse('https://jobicy.com/api/v2/remote-jobs?count=50', {
      jobs: [
        {
          jobTitle: 'Platform Engineer',
          companyName: 'Acme',
          jobDescription: '<p>Go.</p>',
          url: 'https://jobicy.com/jobs/1',
          jobIndustry: ['Software Engineering'],
          jobType: ['Full-Time'],
          jobGeo: 'USA',
          pubDate: '2026-01-14T04:00:00+00:00',
          salaryMin: 90000,
          salaryMax: 120000,
          salaryCurrency: 'USD',
          salaryPeriod: 'yearly',
        },
      ],
    });

    expect(feed.jobs).toHaveLength(1);
    expect(feed.jobs[0]).toMatchObject({
      title: 'Platform Engineer',
      companyName: 'Acme',
      employmentType: 'full_time',
      locationRestriction: 'USA',
      salary: { min: 90000, max: 120000, currency: 'USD', period: 'year' },
    });
  });

  it('parses Arbeitnow feeds with escaped HTML', () => {
    const feed = parse('https://www.arbeitnow.com/api/job-board-api', {
      data: [
        {
          title: 'Senior Python Backend Engineer',
          company_name: 'Acme',
          description: '&lt;p&gt;Django.&lt;/p&gt;',
          url: 'https://arbeitnow.com/1',
          remote: true,
          created_at: Math.floor(Date.parse('2026-01-14T03:00:00Z') / 1000),
          tags: ['Technology'],
          location: 'Remote',
        },
        {
          title: 'Warehouse Team Member',
          company_name: 'Acme',
          description: '&lt;p&gt;Pick.&lt;/p&gt;',
          url: 'https://arbeitnow.com/2',
          remote: true,
          created_at: Math.floor(Date.parse('2026-01-14T03:00:00Z') / 1000),
          tags: ['Supply Chain'],
          location: 'Remote',
        },
      ],
    });

    expect(feed.jobs).toHaveLength(1);
    expect(feed.jobs[0]).toMatchObject({
      title: 'Senior Python Backend Engineer',
      companyName: 'Acme',
      description: 'Django.',
    });
  });

  it('parses Working Nomads feeds', () => {
    const feed = parse('https://www.workingnomads.com/api/exposed_jobs/', [
      {
        title: 'Site Reliability Engineer',
        company_name: 'Acme',
        description: '<p>SRE.</p>',
        url: 'https://workingnomads.com/1',
        category_name: 'Development',
        pub_date: '2026-01-14T02:00:00-05:00',
        tags: 'sre,aws',
        location: 'Europe',
      },
    ]);

    expect(feed.jobs).toHaveLength(1);
    expect(feed.jobs[0]).toMatchObject({
      title: 'Site Reliability Engineer',
      tags: ['sre', 'aws'],
      locationRestriction: 'Europe',
    });
  });

  it('parses We Work Remotely RSS feeds', () => {
    const rss = `<?xml version="1.0"?>
<rss version="2.0"><channel><title>We Work Remotely</title>
<item>
<media:content url="https://example/logo.gif" type="image/png"/>
<title>Acme: Senior Backend Engineer</title>
<region>Anywhere in the World</region>
<country></country>
<state>New York</state>
<skills>Go, Postgres</skills>
<category>Back-End Programming</category>
<type>Full-Time</type>
<description>&lt;p&gt;Build services.&lt;/p&gt;</description>
<pubDate>Wed, 14 Jan 2026 01:00:00 +0000</pubDate>
<guid>https://weworkremotely.com/remote-jobs/acme-senior-backend-engineer</guid>
<link>https://weworkremotely.com/remote-jobs/acme-senior-backend-engineer?utm_source=rss&amp;utm_medium=feed</link>
</item>
</channel></rss>`;
    const feed = parse('https://weworkremotely.com/remote-jobs.rss', rss);

    expect(feed.fetched).toBe(1);
    expect(feed.jobs).toHaveLength(1);
    expect(feed.jobs[0]).toMatchObject({
      sourceUrl: 'https://weworkremotely.com/remote-jobs/acme-senior-backend-engineer',
      title: 'Senior Backend Engineer',
      companyName: 'Acme',
      employmentType: 'full_time',
      locationRestriction: 'Anywhere in the World',
      tags: ['go', 'postgres'],
      description: 'Build services.',
    });
  });

  it('parses Workable accounts', () => {
    const feed = parse('https://apply.workable.com/api/v1/widget/accounts/acme?details=true', {
      name: 'Acme',
      jobs: [
        {
          title: 'ML Engineer',
          shortcode: 'ABC',
          url: 'https://apply.workable.com/j/ABC',
          description: '<p>Train models.</p>',
          employment_type: 'Full-time',
          telecommuting: true,
          published_on: '2026-01-14',
          city: 'Paris',
          country: 'France',
          department: 'Engineering',
          function: 'Engineering',
          industry: 'Computer Software',
        },
      ],
    });

    expect(feed.jobs).toHaveLength(1);
    expect(feed.jobs[0]).toMatchObject({
      title: 'ML Engineer',
      companyName: 'Acme',
      locationRestriction: 'Paris, France',
      tags: ['engineering'],
    });
  });

  it('treats an empty source payload as zero jobs and rejects unknown shapes', () => {
    expect(parse('https://feed.example/jobs.json', { jobs: [] })).toEqual({ fetched: 0, jobs: [] });
    expect(parse('https://feed.example/jobs.json', [])).toEqual({ fetched: 0, jobs: [] });
    expect(() => parse('https://feed.example/jobs.json', { hello: 'world' })).toThrow(
      'unrecognized response shape',
    );
    expect(() => parse('https://feed.example/jobs.json', '{not-json')).toThrow('valid JSON');
    expect(() => parse('https://feed.example/jobs.rss', '<html><body>nope</body></html>')).toThrow(
      'recognized feed',
    );
  });
});

describe('populate parsing helpers', () => {
  it('converts HTML descriptions to readable plain text', () => {
    expect(
      htmlToText('<p>Build <strong>remote</strong> tools &amp; APIs.</p><ul><li>TypeScript</li></ul>'),
    ).toBe('Build remote tools & APIs.\nTypeScript');
  });

  it('parses common salary formats without inventing currency or period', () => {
    expect(parseSalaryString('$75k - $95k')).toEqual({
      min: 75000,
      max: 95000,
      currency: 'USD',
      period: 'year',
    });
    expect(parseSalaryString('$14 - $20/hour')).toEqual({
      min: 14,
      max: 20,
      currency: 'USD',
      period: 'hour',
    });
    expect(parseSalaryString('€3.5k-€5k/month')).toEqual({
      min: 3500,
      max: 5000,
      currency: 'EUR',
      period: 'month',
    });
    expect(parseSalaryString('$35,3k - $52k')).toEqual({
      min: 35300,
      max: 52000,
      currency: 'USD',
      period: 'year',
    });
    expect(parseSalaryString('OTE $25k - $35k')?.min).toBe(25000);
    expect(parseSalaryString('competitive')).toBeNull();
    expect(parseSalaryString('')).toBeNull();
  });
});
