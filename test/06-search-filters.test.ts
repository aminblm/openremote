import { describe, expect, it } from 'vitest';
import { createCompany, createJob, registerUser, withServer, type TestServer } from './harness.js';

async function seed(server: TestServer) {
  const owner = await registerUser(server, 'seeder@example.com');
  const company = await createCompany(server, owner.token, 'Seed Co');
  const base = { remote_type: 'fully_remote', employment_type: 'full_time', apply_url: 'https://seed.example/apply' };

  server.clock.advance(1000);
  const rust = await createJob(server, owner.token, company.id, {
    ...base,
    title: 'Rust Systems Engineer',
    description: 'Own our Rust services and distributed systems.',
    tags: ['rust', 'systems'],
    location_restriction: 'US only',
    salary: { min: 120000, max: 160000, currency: 'USD' },
  });
  server.clock.advance(1000);
  const frontend = await createJob(server, owner.token, company.id, {
    ...base,
    title: 'Frontend Developer',
    description: 'Build accessible UIs in React and TypeScript. We also use Rust on the edge.',
    tags: ['react', 'typescript'],
    location_restriction: 'worldwide',
    remote_type: 'hybrid',
    employment_type: 'contract',
    salary: { min: 70000, max: 90000, currency: 'USD' },
  });
  server.clock.advance(1000);
  const backend = await createJob(server, owner.token, company.id, {
    ...base,
    title: 'Backend PostgreSQL Engineer',
    description: 'Design resilient APIs and data models with TypeScript.',
    tags: ['typescript', 'postgresql'],
    location_restriction: 'Europe',
    salary: { min: 80000, max: 110000, currency: 'EUR' },
  });
  server.clock.advance(1000);
  const noSalary = await createJob(server, owner.token, company.id, {
    ...base,
    title: 'Community Manager',
    description: 'Grow our developer community.',
    tags: ['community'],
  });
  server.clock.advance(1000);
  const draft = await createJob(server, owner.token, company.id, {
    ...base,
    title: 'Rust Intern',
    description: 'Rust internship.',
    status: 'draft',
  });
  server.clock.advance(1000);
  const closed = await createJob(server, owner.token, company.id, {
    ...base,
    title: 'Rust Architect',
    description: 'Rust architecture role.',
  });
  await server.request('POST', `/v1/jobs/${closed.id}/close`, { token: owner.token });
  return { owner, company, rust, frontend, backend, noSalary, draft, closed };
}

describe('search, filters and sorting', () => {
  it('searches title, description and tags with optional relevance ranking', async () => {
    await withServer(async (server) => {
      const { rust, frontend, backend } = await seed(server);

      const ts = await server.request('GET', '/v1/jobs?q=typescript');
      expect(ts.status).toBe(200);
      expect(ts.body.data.map((j: { id: string }) => j.id).sort()).toEqual([frontend.id, backend.id].sort());

      const tagMatch = await server.request('GET', '/v1/jobs?q=postgresql');
      expect(tagMatch.body.data.map((j: { id: string }) => j.id)).toEqual([backend.id]);

      const ranked = await server.request('GET', '/v1/jobs?q=rust&sort=relevance');
      expect(ranked.status).toBe(200);
      expect(ranked.body.data.map((j: { id: string }) => j.id)).toEqual([rust.id, frontend.id]);

      const noMatch = await server.request('GET', '/v1/jobs?q=quantum');
      expect(noMatch.body.data).toEqual([]);
      expect(noMatch.body.pagination.total).toBe(0);

      const relevanceWithoutQuery = await server.request('GET', '/v1/jobs?sort=relevance');
      expect(relevanceWithoutQuery.status).toBe(422);
    });
  });

  it('applies every filter with AND semantics and combines them', async () => {
    await withServer(async (server) => {
      const { rust, frontend, backend, noSalary } = await seed(server);

      const hybrid = await server.request('GET', '/v1/jobs?remote_type=hybrid');
      expect(hybrid.body.data.map((j: { id: string }) => j.id)).toEqual([frontend.id]);

      const contract = await server.request('GET', '/v1/jobs?employment_type=contract');
      expect(contract.body.data.map((j: { id: string }) => j.id)).toEqual([frontend.id]);

      const react = await server.request('GET', '/v1/jobs?tags=react');
      expect(react.body.data.map((j: { id: string }) => j.id)).toEqual([frontend.id]);

      const andTags = await server.request('GET', '/v1/jobs?tags=react,typescript');
      expect(andTags.body.data.map((j: { id: string }) => j.id)).toEqual([frontend.id]);

      const repeatedTags = await server.request('GET', '/v1/jobs?tags=typescript&tags=postgresql');
      expect(repeatedTags.body.data.map((j: { id: string }) => j.id)).toEqual([backend.id]);

      const salary = await server.request('GET', '/v1/jobs?min_salary=115000');
      expect(salary.body.data.map((j: { id: string }) => j.id)).toEqual([rust.id]);

      const salaryFloor = await server.request('GET', '/v1/jobs?min_salary=90000');
      expect(salaryFloor.body.data.map((j: { id: string }) => j.id).sort()).toEqual(
        [rust.id, frontend.id, backend.id].sort(),
      );
      expect(salaryFloor.body.data.map((j: { id: string }) => j.id)).not.toContain(noSalary.id);

      const location = await server.request('GET', '/v1/jobs?location_restriction=us%20ONLY');
      expect(location.body.data.map((j: { id: string }) => j.id)).toEqual([rust.id]);

      const combined = await server.request('GET', '/v1/jobs?q=typescript&remote_type=hybrid&tags=react');
      expect(combined.body.data.map((j: { id: string }) => j.id)).toEqual([frontend.id]);

      const impossible = await server.request('GET', '/v1/jobs?remote_type=hybrid&employment_type=full_time');
      expect(impossible.body.data).toEqual([]);
    });
  });

  it('paginates newest-first and excludes draft, closed and expired jobs', async () => {
    await withServer(async (server) => {
      const { owner, company } = await seed(server);
      server.clock.advance(1000);
      const extra = await createJob(server, owner.token, company.id, { title: 'Newest Job' });

      const page1 = await server.request('GET', '/v1/jobs?limit=2&offset=0');
      expect(page1.status).toBe(200);
      expect(page1.body.data).toHaveLength(2);
      expect(page1.body.data[0].id).toBe(extra.id);
      expect(page1.body.pagination).toEqual({ total: 5, limit: 2, offset: 0 });

      const page2 = await server.request('GET', '/v1/jobs?limit=2&offset=2');
      expect(page2.body.data).toHaveLength(2);
      expect(page2.body.pagination).toEqual({ total: 5, limit: 2, offset: 2 });
      const ids = [...page1.body.data, ...page2.body.data].map((j: { id: string }) => j.id);
      expect(new Set(ids).size).toBe(4);

      const beyond = await server.request('GET', '/v1/jobs?limit=2&offset=50');
      expect(beyond.body.data).toEqual([]);
      expect(beyond.body.pagination.total).toBe(5);

      for (const bad of [
        '/v1/jobs?limit=0',
        '/v1/jobs?limit=101',
        '/v1/jobs?limit=abc',
        '/v1/jobs?offset=-1',
        '/v1/jobs?sort=oldest',
        '/v1/jobs?remote_type=onsite',
        '/v1/jobs?employment_type=internship',
        '/v1/jobs?min_salary=-5',
        '/v1/jobs?min_salary=abc',
      ]) {
        const res = await server.request('GET', bad);
        expect(res.status, bad).toBe(422);
      }

      // Advancing past expiry removes the remaining jobs from discovery.
      server.clock.advance(31 * 24 * 60 * 60 * 1000);
      expect((await server.request('GET', '/v1/jobs')).body.pagination.total).toBe(0);
    });
  });
});
