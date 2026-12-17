import { describe, expect, it } from 'vitest';
import { createClock, registerUser, withServer } from './harness.js';

describe('rate limiting', () => {
  it('limits public reads per IP and resets on the next window', async () => {
    const clock = createClock('2026-01-15T12:00:10.000Z');
    await withServer(
      async (server) => {
        expect((await server.request('GET', '/v1/jobs')).status).toBe(200);
        expect((await server.request('GET', '/v1/jobs')).status).toBe(200);
        const limited = await server.request('GET', '/v1/jobs');
        expect(limited.status).toBe(429);
        expect(limited.headers.get('content-type')).toContain('application/problem+json');
        expect(limited.body.status).toBe(429);
        expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
        // Other limit buckets are independent: registering still works.
        const user = await server.request('POST', '/v1/auth/register', {
          body: { email: 'public@example.com', password: 'password123' },
        });
        expect(user.status).toBe(201);

        clock.advance(50_000); // into the next minute window
        expect((await server.request('GET', '/v1/jobs')).status).toBe(200);
      },
      {
        clock,
        env: {
          RATE_LIMIT_ENABLED: 'true',
          RATE_LIMIT_PUBLIC_PER_MINUTE: '2',
          RATE_LIMIT_AUTH_PER_MINUTE: '20',
          RATE_LIMIT_WRITE_PER_MINUTE: '20',
        },
      },
    );
  });

  it('limits auth endpoints and writes per user', async () => {
    const clock = createClock('2026-01-15T12:00:10.000Z');
    await withServer(
      async (server) => {
        for (let i = 0; i < 3; i++) {
          const res = await server.request('POST', '/v1/auth/login', {
            body: { email: 'nobody@example.com', password: 'password123' },
          });
          expect(res.status).toBe(401);
        }
        const limited = await server.request('POST', '/v1/auth/login', {
          body: { email: 'nobody@example.com', password: 'password123' },
        });
        expect(limited.status).toBe(429);
        expect(limited.headers.get('retry-after')).toBeTruthy();

        clock.advance(60_000);
        const alice = await server.request('POST', '/v1/auth/register', {
          body: { email: 'alice@example.com', password: 'password123' },
        });
        expect(alice.status).toBe(201);

        // Writes: two allowed per user per window.
        const tokenA = alice.body.tokens.access_token as string;
        const registerWrite = (token: string, name: string) =>
          server.request('POST', '/v1/companies', { token, body: { name } });
        expect((await registerWrite(tokenA, 'One')).status).toBe(201);
        expect((await registerWrite(tokenA, 'Two')).status).toBe(201);
        const writeLimited = await registerWrite(tokenA, 'Three');
        expect(writeLimited.status).toBe(429);

        // A different user has their own write bucket (auth bucket has room).
        const bob = await server.request('POST', '/v1/auth/register', {
          body: { email: 'bob@example.com', password: 'password123' },
        });
        expect(bob.status).toBe(201);
        const tokenB = bob.body.tokens.access_token as string;
        expect((await registerWrite(tokenB, 'Bob Co')).status).toBe(201);

        // Reads by Bob are unaffected by Alice's write bucket.
        expect((await server.request('GET', '/v1/jobs', { token: tokenB })).status).toBe(200);
      },
      {
        clock,
        env: {
          RATE_LIMIT_ENABLED: 'true',
          RATE_LIMIT_PUBLIC_PER_MINUTE: '50',
          RATE_LIMIT_AUTH_PER_MINUTE: '3',
          RATE_LIMIT_WRITE_PER_MINUTE: '2',
        },
      },
    );
  });

  it('can be disabled by configuration', async () => {
    await withServer(
      async (server) => {
        for (let i = 0; i < 10; i++) {
          expect((await server.request('GET', '/v1/jobs')).status).toBe(200);
        }
      },
      {
        env: {
          RATE_LIMIT_ENABLED: 'false',
          RATE_LIMIT_PUBLIC_PER_MINUTE: '1',
          RATE_LIMIT_AUTH_PER_MINUTE: '1',
          RATE_LIMIT_WRITE_PER_MINUTE: '1',
        },
      },
    );
  });
});

void registerUser;
