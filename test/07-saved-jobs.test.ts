import { describe, expect, it } from 'vitest';
import { createCompany, createJob, makeAdmin, registerUser, withServer } from './harness.js';

const MISSING = '00000000-0000-4000-8000-000000000000';

describe('saved jobs', () => {
  it('saves, lists and unsaves jobs idempotently', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const seeker = await registerUser(server, 'seeker@example.com');
      const company = await createCompany(server, owner.token);
      const first = await createJob(server, owner.token, company.id, { title: 'First' });
      server.clock.advance(1000);
      const second = await createJob(server, owner.token, company.id, { title: 'Second' });

      expect((await server.request('GET', '/v1/me/saved-jobs')).status).toBe(401);
      expect((await server.request('PUT', `/v1/me/saved-jobs/${first.id}`)).status).toBe(401);
      expect((await server.request('DELETE', `/v1/me/saved-jobs/${first.id}`)).status).toBe(401);

      expect((await server.request('PUT', `/v1/me/saved-jobs/${first.id}`, { token: seeker.token })).status).toBe(204);
      expect((await server.request('PUT', `/v1/me/saved-jobs/${first.id}`, { token: seeker.token })).status).toBe(204);
      server.clock.advance(1000);
      expect((await server.request('PUT', `/v1/me/saved-jobs/${second.id}`, { token: seeker.token })).status).toBe(204);

      const list = await server.request('GET', '/v1/me/saved-jobs', { token: seeker.token });
      expect(list.status).toBe(200);
      expect(list.body.data.map((j: { id: string }) => j.id)).toEqual([second.id, first.id]);
      expect(list.body.data[0].title).toBe('Second');

      expect((await server.request('DELETE', `/v1/me/saved-jobs/${first.id}`, { token: seeker.token })).status).toBe(204);
      expect((await server.request('DELETE', `/v1/me/saved-jobs/${first.id}`, { token: seeker.token })).status).toBe(204);
      const after = await server.request('GET', '/v1/me/saved-jobs', { token: seeker.token });
      expect(after.body.data.map((j: { id: string }) => j.id)).toEqual([second.id]);
    });
  });

  it('rejects saving unknown, draft or hidden jobs but allows closed ones', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const admin = await registerUser(server, 'admin@example.com');
      await makeAdmin(server, admin);
      const seeker = await registerUser(server, 'seeker@example.com');
      const company = await createCompany(server, owner.token);
      const draft = await createJob(server, owner.token, company.id, { title: 'Draft', status: 'draft' });
      const hidden = await createJob(server, owner.token, company.id, { title: 'Hidden' });
      await server.request('POST', `/v1/admin/jobs/${hidden.id}/hide`, { token: admin.token });
      const closed = await createJob(server, owner.token, company.id, { title: 'Closed' });
      await server.request('POST', `/v1/jobs/${closed.id}/close`, { token: owner.token });

      expect((await server.request('PUT', `/v1/me/saved-jobs/${MISSING}`, { token: seeker.token })).status).toBe(404);
      expect((await server.request('PUT', `/v1/me/saved-jobs/${draft.id}`, { token: seeker.token })).status).toBe(404);
      expect((await server.request('PUT', `/v1/me/saved-jobs/${hidden.id}`, { token: seeker.token })).status).toBe(404);
      expect((await server.request('PUT', `/v1/me/saved-jobs/${closed.id}`, { token: seeker.token })).status).toBe(204);

      const list = await server.request('GET', '/v1/me/saved-jobs', { token: seeker.token });
      expect(list.body.data.map((j: { id: string; status: string }) => [j.id, j.status])).toEqual([[closed.id, 'closed']]);
    });
  });

  it('drops saved jobs when the owning company is deleted', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const seeker = await registerUser(server, 'seeker@example.com');
      const company = await createCompany(server, owner.token);
      const job = await createJob(server, owner.token, company.id);
      await server.request('PUT', `/v1/me/saved-jobs/${job.id}`, { token: seeker.token });

      expect((await server.request('DELETE', `/v1/companies/${company.id}`, { token: owner.token })).status).toBe(204);
      const list = await server.request('GET', '/v1/me/saved-jobs', { token: seeker.token });
      expect(list.body.data).toEqual([]);
      expect((await server.request('GET', `/v1/jobs/${job.id}`)).status).toBe(404);
    });
  });
});
