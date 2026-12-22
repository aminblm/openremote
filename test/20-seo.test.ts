import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createCompany, createJob, registerUser, withServer, type TestServer } from './harness.js';

const fixtureRoot = mkdtempSync(path.join(os.tmpdir(), 'openremote-seo-'));
const dist = path.join(fixtureRoot, 'dist');
mkdirSync(dist, { recursive: true });
writeFileSync(
  path.join(dist, 'index.html'),
  '<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>openremote</title><meta name="description" content="old" /></head><body><div id="root"></div></body></html>',
);

const env = { WEB_DIST: dist, APP_URL: 'https://openremote.test' };

afterAll(() => {
  rmSync(fixtureRoot, { recursive: true, force: true });
});

async function seedJob(server: TestServer) {
  const owner = await registerUser(server, 'seo@example.com');
  const company = await createCompany(server, owner.token, 'Acme Remote');
  const job = await createJob(server, owner.token, company.id, {
    title: 'Staff Rust Engineer',
    description: 'Own the Rust services that power remote hiring.',
    tags: ['rust'],
  });
  return { owner, company, job };
}

describe('SEO and AEO', () => {
  it('injects canonical, social and JSON-LD metadata into the SPA shell', async () => {
    await withServer(
      async (server) => {
        const { job, company } = await seedJob(server);

        const home = await server.request('GET', '/');
        expect(home.status).toBe(200);
        expect(home.text).toContain('<link rel="canonical" href="https://openremote.test/" />');
        expect(home.text).toContain('property="og:title"');
        expect(home.text).toContain('"@type":"WebSite"');
        expect(home.text).toContain('"@type":"Organization"');
        expect(home.text).not.toContain('content="old"');
        expect(home.text).toContain('<div id="root"></div>');

        const detail = await server.request('GET', `/jobs/${job.id}`);
        expect(detail.status).toBe(200);
        expect(detail.text).toContain('<title>Staff Rust Engineer at Acme Remote — openremote</title>');
        expect(detail.text).toContain(`<link rel="canonical" href="https://openremote.test/jobs/${job.id}" />`);
        expect(detail.text).toContain('"@type":"JobPosting"');
        expect(detail.text).toContain('"jobLocationType":"TELECOMMUTE"');
        expect(detail.text).toContain('"applicantLocationRequirements"');
        expect(detail.text).toContain('"@type":"Organization"');
        expect(detail.text).toContain('"@type":"WebSite"');
        expect(detail.text).toContain(`https://openremote.test/og/jobs/${job.id}.svg`);

        const companyPage = await server.request('GET', `/companies/${company.id}`);
        expect(companyPage.status).toBe(200);
        expect(companyPage.text).toContain('Acme Remote jobs and company profile');
      },
      { env },
    );
  });

  it('marks private, missing and closed pages noindex', async () => {
    await withServer(
      async (server) => {
        const { owner, job } = await seedJob(server);

        const account = await server.request('GET', '/account');
        expect(account.text).toContain('<meta name="robots" content="noindex, nofollow" />');

        const missing = await server.request('GET', '/jobs/00000000-0000-4000-8000-000000000000');
        expect(missing.text).toContain('noindex');
        expect(missing.text).not.toContain('"@type":"JobPosting"');

        await server.request('POST', `/v1/jobs/${job.id}/close`, { token: owner.token });
        const closed = await server.request('GET', `/jobs/${job.id}`);
        expect(closed.text).toContain('<meta name="robots" content="noindex, follow" />');
        expect(closed.text).not.toContain('"@type":"JobPosting"');
      },
      { env },
    );
  });

  it('serves robots.txt, sitemap.xml, llms.txt and the OG images', async () => {
    await withServer(
      async (server) => {
        const { job } = await seedJob(server);

        const robots = await server.request('GET', '/robots.txt');
        expect(robots.status).toBe(200);
        expect(robots.headers.get('content-type')).toContain('text/plain');
        expect(robots.text).toContain('User-agent: GPTBot');
        expect(robots.text).toContain('Disallow: /account');
        expect(robots.text).not.toContain('Disallow: /v1');
        expect(robots.text).toContain('Sitemap: https://openremote.test/sitemap.xml');

        const sitemap = await server.request('GET', '/sitemap.xml');
        expect(sitemap.status).toBe(200);
        expect(sitemap.headers.get('content-type')).toContain('application/xml');
        expect(sitemap.text).toContain(`https://openremote.test/jobs/${job.id}`);
        expect(sitemap.text).toContain('https://openremote.test/companies');

        const llms = await server.request('GET', '/llms.txt');
        expect(llms.status).toBe(200);
        expect(llms.text).toContain('# openremote');
        expect(llms.text).toContain('https://openremote.test/v1/openapi.json');

        const llmsFull = await server.request('GET', '/llms-full.txt');
        expect(llmsFull.status).toBe(200);
        expect(llmsFull.text).toContain('## API');
        expect(llmsFull.text).toContain('## Frequently asked questions');

        const og = await server.request('GET', `/og/jobs/${job.id}.svg`);
        expect(og.status).toBe(200);
        expect(og.headers.get('content-type')).toContain('image/svg+xml');
        expect(og.text).toContain('Staff Rust Engineer');

        const fallback = await server.request('GET', '/og/default.svg');
        expect(fallback.status).toBe(200);
        expect(fallback.text).toContain('<svg');
        expect(fallback.text).toContain('openremote.test');
      },
      { env },
    );
  });
});
