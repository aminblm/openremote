import { describe, expect, it } from 'vitest';
import { withServer } from './harness.js';

describe('walking skeleton', () => {
  it('returns a validated empty job page', async () => {
    await withServer(async (server) => {
      const res = await server.request('GET', '/v1/jobs');
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(res.body).toEqual({ data: [], pagination: { total: 0, limit: 20, offset: 0 } });
    });
  });

  it('returns RFC 9457 problem+json for unknown routes', async () => {
    await withServer(async (server) => {
      const res = await server.request('GET', '/v1/does-not-exist');
      expect(res.status).toBe(404);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(res.body.type).toBe('about:blank');
      expect(res.body.title).toBe('Not Found');
      expect(res.body.status).toBe(404);
      expect(typeof res.body.detail).toBe('string');
    });
  });

  it('returns problem+json for malformed JSON bodies', async () => {
    await withServer(async (server) => {
      const res = await server.request('POST', '/v1/auth/register', { rawBody: '{"email": ' });
      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(res.body.status).toBe(400);
    });
  });

  it('serves the OpenAPI document', async () => {
    await withServer(async (server) => {
      const res = await server.request('GET', '/v1/openapi.json');
      expect(res.status).toBe(200);
      expect(res.body.openapi).toMatch(/^3\./);
      expect(res.body.paths['/v1/jobs']).toBeTruthy();
    });
  });

  it('serves docs when enabled and hides them when disabled', async () => {
    await withServer(async (server) => {
      const res = await server.request('GET', '/docs');
      expect(res.status).toBe(200);
      expect(res.text).toContain('swagger-ui');
    });
    await withServer(
      async (server) => {
        const res = await server.request('GET', '/docs');
        expect(res.status).toBe(404);
        expect(res.body.status).toBe(404);
      },
      { env: { DOCS_ENABLED: 'false' } },
    );
  });
});
