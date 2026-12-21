import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { withServer } from './harness.js';

const fixtureRoot = mkdtempSync(path.join(os.tmpdir(), 'openremote-web-'));
const dist = path.join(fixtureRoot, 'dist');
const empty = path.join(fixtureRoot, 'empty');
mkdirSync(path.join(dist, 'assets'), { recursive: true });
mkdirSync(empty, { recursive: true });
writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>openremote</title><div id="root">SPA SHELL</div>');
writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log("spa");');

afterAll(() => {
  rmSync(fixtureRoot, { recursive: true, force: true });
});

describe('SPA static serving', () => {
  it('serves built assets and history fallback without disturbing the API', async () => {
    await withServer(
      async (server) => {
        const root = await server.request('GET', '/');
        expect(root.status).toBe(200);
        expect(root.headers.get('content-type')).toContain('text/html');
        expect(root.text).toContain('SPA SHELL');

        const nested = await server.request('GET', '/console/abc/jobs/new');
        expect(nested.status).toBe(200);
        expect(nested.text).toContain('SPA SHELL');

        const asset = await server.request('GET', '/assets/app.js');
        expect(asset.status).toBe(200);
        expect(asset.text).toContain('console.log');

        const missingAsset = await server.request('GET', '/assets/missing.js');
        expect(missingAsset.status).toBe(404);
        expect(missingAsset.headers.get('content-type')).toContain('application/problem+json');

        const verifyOtpPage = await server.request('GET', '/verify-otp');
        expect(verifyOtpPage.status).toBe(200);
        expect(verifyOtpPage.headers.get('referrer-policy')).toBeNull();
        expect(verifyOtpPage.text).toContain('SPA SHELL');

        const reset = await server.request('GET', '/reset-password?token=abc');
        expect(reset.status).toBe(200);
        expect(reset.headers.get('referrer-policy')).toBe('no-referrer');

        const apiMissing = await server.request('GET', '/v1/nope');
        expect(apiMissing.status).toBe(404);
        expect(apiMissing.headers.get('content-type')).toContain('application/problem+json');

        const health = await fetch(`${server.baseUrl}/healthz`);
        expect(health.status).toBe(200);
        expect(await health.json()).toEqual({ status: 'ok' });

        const docs = await server.request('GET', '/docs');
        expect(docs.status).toBe(200);
        expect(docs.text).toContain('swagger-ui');

        const post = await server.request('POST', '/console/some-route', { body: {} });
        expect(post.status).toBe(404);
        expect(post.headers.get('content-type')).toContain('application/problem+json');

        const feed = await server.request('GET', '/v1/jobs/feed');
        expect(feed.status).toBe(200);
        expect(feed.headers.get('content-type')).toContain('application/rss+xml');
      },
      { env: { WEB_DIST: dist } },
    );
  });

  it('keeps API-only behaviour when no web build exists', async () => {
    await withServer(
      async (server) => {
        const root = await server.request('GET', '/');
        expect(root.status).toBe(404);
        expect(root.headers.get('content-type')).toContain('application/problem+json');
        const jobs = await server.request('GET', '/v1/jobs');
        expect(jobs.status).toBe(200);
        expect(jobs.body.data).toEqual([]);
      },
      { env: { WEB_DIST: empty } },
    );
  });
});
