import { describe, expect, it } from 'vitest';
import { createCompany, createJob, registerUser, withServer } from './harness.js';

describe('companies and membership', () => {
  it('creates a company and exposes a public profile', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const created = await server.request('POST', '/v1/companies', {
        token: owner.token,
        body: { name: 'Remote Works', website: 'https://remote.example', logo_url: 'https://remote.example/logo.png' },
      });
      expect(created.status).toBe(201);
      expect(created.body.name).toBe('Remote Works');
      expect(created.body.website).toBe('https://remote.example');

      const publicRead = await server.request('GET', `/v1/companies/${created.body.id}`);
      expect(publicRead.status).toBe(200);
      expect(publicRead.body.id).toBe(created.body.id);

      const missing = await server.request('GET', '/v1/companies/00000000-0000-4000-8000-000000000000');
      expect(missing.status).toBe(404);

      const invalid = await server.request('POST', '/v1/companies', {
        token: owner.token,
        body: { name: '', website: 'not-a-url' },
      });
      expect(invalid.status).toBe(422);
      expect(invalid.body.errors.map((e: { path: string }) => e.path)).toEqual(
        expect.arrayContaining(['name', 'website']),
      );
    });
  });

  it('lets owners edit the profile and keeps members and outsiders out', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const member = await registerUser(server, 'member@example.com');
      const outsider = await registerUser(server, 'outsider@example.com');
      const company = await createCompany(server, owner.token);
      await server.request('POST', `/v1/companies/${company.id}/members`, {
        token: owner.token,
        body: { email: member.email },
      });

      const patched = await server.request('PATCH', `/v1/companies/${company.id}`, {
        token: owner.token,
        body: { name: 'Renamed Co', website: null },
      });
      expect(patched.status).toBe(200);
      expect(patched.body.name).toBe('Renamed Co');
      expect(patched.body.website).toBeNull();
      expect(patched.body.updated_at >= company.updated_at).toBe(true);

      expect(
        (await server.request('PATCH', `/v1/companies/${company.id}`, { token: member.token, body: { name: 'X' } }))
          .status,
      ).toBe(403);
      expect(
        (await server.request('PATCH', `/v1/companies/${company.id}`, { token: outsider.token, body: { name: 'X' } }))
          .status,
      ).toBe(403);
      expect((await server.request('PATCH', `/v1/companies/${company.id}`, { body: { name: 'X' } })).status).toBe(401);
    });
  });

  it('manages members with owner-only controls', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const member = await registerUser(server, 'member@example.com');
      const second = await registerUser(server, 'second@example.com');
      const company = await createCompany(server, owner.token);

      const added = await server.request('POST', `/v1/companies/${company.id}/members`, {
        token: owner.token,
        body: { email: member.email, role: 'member' },
      });
      expect(added.status).toBe(201);
      expect(added.body.user_id).toBe(member.id);
      expect(added.body.role).toBe('member');

      const duplicate = await server.request('POST', `/v1/companies/${company.id}/members`, {
        token: owner.token,
        body: { email: member.email },
      });
      expect(duplicate.status).toBe(409);

      const unknown = await server.request('POST', `/v1/companies/${company.id}/members`, {
        token: owner.token,
        body: { email: 'ghost@example.com' },
      });
      expect(unknown.status).toBe(404);

      const badRole = await server.request('POST', `/v1/companies/${company.id}/members`, {
        token: owner.token,
        body: { email: second.email, role: 'boss' },
      });
      expect(badRole.status).toBe(422);

      // Members may list but not add.
      const list = await server.request('GET', `/v1/companies/${company.id}/members`, { token: member.token });
      expect(list.status).toBe(200);
      expect(list.body.data.map((m: { email: string }) => m.email).sort()).toEqual([
        'member@example.com',
        'owner@example.com',
      ]);
      expect(
        (
          await server.request('POST', `/v1/companies/${company.id}/members`, {
            token: member.token,
            body: { email: second.email },
          })
        ).status,
      ).toBe(403);
      expect((await server.request('GET', `/v1/companies/${company.id}/members`)).status).toBe(401);

      // The last owner cannot leave.
      expect((await server.request('DELETE', `/v1/companies/${company.id}/members/me`, { token: owner.token })).status).toBe(
        409,
      );

      // A member may leave.
      expect((await server.request('DELETE', `/v1/companies/${company.id}/members/me`, { token: member.token })).status).toBe(
        204,
      );
      expect(
        (await server.request('GET', `/v1/companies/${company.id}/members`, { token: member.token })).status,
      ).toBe(403);

      // Add as owner, then the original owner can leave.
      await server.request('POST', `/v1/companies/${company.id}/members`, {
        token: owner.token,
        body: { email: second.email, role: 'owner' },
      });
      expect((await server.request('DELETE', `/v1/companies/${company.id}/members/me`, { token: owner.token })).status).toBe(
        204,
      );
      // Second owner is now the last owner and cannot be removed by anyone (only owner is self).
      expect(
        (await server.request('DELETE', `/v1/companies/${company.id}/members/${second.id}`, { token: second.token }))
          .status,
      ).toBe(409);
    });
  });

  it('transfers ownership and demotes the caller', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const member = await registerUser(server, 'member@example.com');
      const company = await createCompany(server, owner.token);
      await server.request('POST', `/v1/companies/${company.id}/members`, {
        token: owner.token,
        body: { email: member.email },
      });

      const toSelf = await server.request('POST', `/v1/companies/${company.id}/transfer-ownership`, {
        token: owner.token,
        body: { user_id: owner.id },
      });
      expect(toSelf.status).toBe(422);

      const toOutsider = await server.request('POST', `/v1/companies/${company.id}/transfer-ownership`, {
        token: owner.token,
        body: { user_id: '00000000-0000-4000-8000-000000000000' },
      });
      expect(toOutsider.status).toBe(422);

      const transfer = await server.request('POST', `/v1/companies/${company.id}/transfer-ownership`, {
        token: owner.token,
        body: { user_id: member.id },
      });
      expect(transfer.status).toBe(204);

      // Old owner is now a member and cannot edit or add.
      expect(
        (await server.request('PATCH', `/v1/companies/${company.id}`, { token: owner.token, body: { name: 'Nope' } }))
          .status,
      ).toBe(403);
      // New owner can edit.
      expect(
        (await server.request('PATCH', `/v1/companies/${company.id}`, { token: member.token, body: { name: 'Owned' } }))
          .status,
      ).toBe(200);
      // Old owner can now leave and delete their account path is unblocked.
      expect((await server.request('DELETE', `/v1/companies/${company.id}/members/me`, { token: owner.token })).status).toBe(
        204,
      );
    });
  });

  it('lists only live jobs on the public company jobs endpoint', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const company = await createCompany(server, owner.token);
      const live = await createJob(server, owner.token, company.id, { title: 'Live Job' });
      await createJob(server, owner.token, company.id, { title: 'Draft Job', status: 'draft' });

      const res = await server.request('GET', `/v1/companies/${company.id}/jobs`);
      expect(res.status).toBe(200);
      expect(res.body.data.map((j: { id: string }) => j.id)).toEqual([live.id]);
      expect((await server.request('GET', '/v1/companies/00000000-0000-4000-8000-000000000000/jobs')).status).toBe(404);
    });
  });
});
