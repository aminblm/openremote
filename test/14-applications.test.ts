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

function profileBody(overrides: Record<string, unknown> = {}) {
  return {
    display_name: 'Ada Lovelace',
    headline: 'Backend engineer',
    summary: 'Builds APIs.',
    skills: ['TypeScript', 'typescript', ' PostgreSQL '],
    website_url: 'https://ada.example',
    linkedin_url: 'https://linkedin.example/ada',
    github_url: 'https://github.example/ada',
    ...overrides,
  };
}

describe('candidate profile', () => {
  it('upserts a private profile with validation and clearing semantics', async () => {
    await withServer(async (server) => {
      const user = await registerUser(server, 'ada@example.com');
      expect((await server.request('GET', '/v1/me/candidate-profile')).status).toBe(401);
      expect((await server.request('GET', '/v1/me/candidate-profile', { token: user.token })).status).toBe(404);

      const invalid = await server.request('PUT', '/v1/me/candidate-profile', {
        token: user.token,
        body: {
          headline: 'x'.repeat(161),
          website_url: 'ftp://ada.example',
          skills: Array.from({ length: 51 }, (_, i) => `skill-${i}`),
        },
      });
      expect(invalid.status).toBe(422);
      const paths = invalid.body.errors.map((e: { path: string }) => e.path);
      expect(paths).toEqual(
        expect.arrayContaining(['display_name', 'headline', 'website_url', 'skills']),
      );

      const badSkill = await server.request('PUT', '/v1/me/candidate-profile', {
        token: user.token,
        body: profileBody({ skills: ['ok', 'x'.repeat(51), ''] }),
      });
      expect(badSkill.status).toBe(422);

      const saved = await server.request('PUT', '/v1/me/candidate-profile', {
        token: user.token,
        body: profileBody(),
      });
      expect(saved.status).toBe(200);
      expect(saved.body.display_name).toBe('Ada Lovelace');
      expect(saved.body.skills).toEqual(['TypeScript', 'PostgreSQL']);
      expect(saved.body.github_url).toBe('https://github.example/ada');
      expect(saved.body.created_at).toBeTruthy();

      const fetched = await server.request('GET', '/v1/me/candidate-profile', { token: user.token });
      expect(fetched.status).toBe(200);
      expect(fetched.body.skills).toEqual(['TypeScript', 'PostgreSQL']);

      const cleared = await server.request('PUT', '/v1/me/candidate-profile', {
        token: user.token,
        body: { display_name: 'Ada', headline: '', summary: null },
      });
      expect(cleared.status).toBe(200);
      expect(cleared.body.headline).toBeNull();
      expect(cleared.body.summary).toBeNull();
      expect(cleared.body.website_url).toBeNull();
      expect(cleared.body.skills).toEqual([]);
      expect(cleared.body.created_at).toBe(saved.body.created_at);
    });
  });
});

describe('applications', () => {
  it('applies with a profile snapshot, enforces every conflict, and keeps it immutable', async () => {
    const clock = createClock();
    await withServer(
      async (server) => {
        const owner = await registerUser(server, 'owner@example.com');
        const applicant = await registerUser(server, 'applicant@example.com');
        const stranger = await registerUser(server, 'stranger@example.com');
        const company = await createCompany(server, owner.token, 'Acme');
        const job = await createJob(server, owner.token, company.id, {
          title: 'Platform Engineer',
          accepts_applications: true,
        });
        expect(job.accepts_applications).toBe(true);

        // Apply target validation: on-platform counts as a target.
        const platformOnly = await server.request('POST', `/v1/companies/${company.id}/jobs`, {
          token: owner.token,
          body: {
            title: 'Only Platform',
            description: 'Apply here.',
            remote_type: 'fully_remote',
            employment_type: 'full_time',
            accepts_applications: true,
            status: 'published',
          },
        });
        expect(platformOnly.status).toBe(201);
        expect(platformOnly.body.apply_url).toBeNull();
        expect(platformOnly.body.apply_email).toBeNull();
        expect(platformOnly.body.accepts_applications).toBe(true);

        const noTarget = await server.request('POST', `/v1/companies/${company.id}/jobs`, {
          token: owner.token,
          body: {
            title: 'No Target',
            description: 'Bad.',
            remote_type: 'fully_remote',
            employment_type: 'full_time',
          },
        });
        expect(noTarget.status).toBe(422);
        expect(noTarget.body.errors.map((e: { path: string }) => e.path)).toContain('apply_url');

        // Turning off accepts_applications without an external target fails.
        const turnOff = await server.request('PATCH', `/v1/jobs/${platformOnly.body.id}`, {
          token: owner.token,
          body: { accepts_applications: false },
        });
        expect(turnOff.status).toBe(422);

        const noProfile = await server.request('POST', `/v1/jobs/${job.id}/applications`, {
          token: applicant.token,
          body: { cover_letter: 'Hello' },
        });
        expect(noProfile.status).toBe(422);
        expect(noProfile.body.errors).toEqual([
          { path: 'profile', message: 'Complete your candidate profile before applying' },
        ]);

        await server.request('PUT', '/v1/me/candidate-profile', { token: applicant.token, body: profileBody() });

        const ownCompany = await server.request('POST', `/v1/jobs/${job.id}/applications`, {
          token: owner.token,
        });
        expect(ownCompany.status).toBe(409);

        const unauth = await server.request('POST', `/v1/jobs/${job.id}/applications`);
        expect(unauth.status).toBe(401);

        const tooLong = await server.request('POST', `/v1/jobs/${job.id}/applications`, {
          token: applicant.token,
          body: { cover_letter: 'x'.repeat(5001) },
        });
        expect(tooLong.status).toBe(422);

        const applied = await server.request('POST', `/v1/jobs/${job.id}/applications`, {
          token: applicant.token,
          body: { cover_letter: '  I would love to help.  ' },
        });
        expect(applied.status).toBe(201);
        expect(applied.body.status).toBe('submitted');
        expect(applied.body.applicant_user_id).toBe(applicant.id);
        expect(applied.body.applicant_email).toBe(applicant.email);
        expect(applied.body.cover_letter).toBe('I would love to help.');
        expect(applied.body.profile).toEqual({
          display_name: 'Ada Lovelace',
          headline: 'Backend engineer',
          summary: 'Builds APIs.',
          skills: ['TypeScript', 'PostgreSQL'],
          website_url: 'https://ada.example',
          linkedin_url: 'https://linkedin.example/ada',
          github_url: 'https://github.example/ada',
        });
        expect(applied.body.job).toEqual({
          id: job.id,
          title: 'Platform Engineer',
          company_id: company.id,
          company_name: 'Acme',
          status: 'published',
        });

        // Duplicate is rejected forever.
        const duplicate = await server.request('POST', `/v1/jobs/${job.id}/applications`, {
          token: applicant.token,
        });
        expect(duplicate.status).toBe(409);

        // Editing the profile later does not change the snapshot.
        await server.request('PUT', '/v1/me/candidate-profile', {
          token: applicant.token,
          body: profileBody({ display_name: 'Ada New Name', skills: ['Haskell'], github_url: null }),
        });
        const asOwner = await server.request('GET', `/v1/applications/${applied.body.id}`, {
          token: owner.token,
        });
        expect(asOwner.status).toBe(200);
        expect(asOwner.body.profile.display_name).toBe('Ada Lovelace');
        expect(asOwner.body.profile.skills).toEqual(['TypeScript', 'PostgreSQL']);

        // Access control.
        expect((await server.request('GET', `/v1/applications/${applied.body.id}`)).status).toBe(401);
        expect(
          (await server.request('GET', `/v1/applications/${applied.body.id}`, { token: stranger.token })).status,
        ).toBe(404);
        expect(
          (await server.request('GET', `/v1/applications/${applied.body.id}`, { token: applicant.token })).status,
        ).toBe(200);
        expect(
          (await server.request('PATCH', `/v1/applications/${applied.body.id}`, {
            token: applicant.token,
            body: { status: 'hired' },
          })).status,
        ).toBe(404);
        expect(
          (await server.request('PATCH', `/v1/applications/${applied.body.id}`, {
            token: stranger.token,
            body: { status: 'hired' },
          })).status,
        ).toBe(404);

        // Not accepting / draft / hidden / closed / expired Jobs.
        const externalOnly = await createJob(server, owner.token, company.id, { title: 'External Only' });
        const notAccepting = await server.request('POST', `/v1/jobs/${externalOnly.id}/applications`, {
          token: applicant.token,
        });
        expect(notAccepting.status).toBe(409);

        const draft = await createJob(server, owner.token, company.id, {
          title: 'Draft',
          status: 'draft',
          accepts_applications: true,
        });
        expect(
          (await server.request('POST', `/v1/jobs/${draft.id}/applications`, { token: applicant.token })).status,
        ).toBe(404);

        const closedJob = await createJob(server, owner.token, company.id, {
          title: 'Closing Soon',
          accepts_applications: true,
        });
        await server.request('POST', `/v1/jobs/${closedJob.id}/close`, { token: owner.token });
        expect(
          (await server.request('POST', `/v1/jobs/${closedJob.id}/applications`, { token: applicant.token })).status,
        ).toBe(409);

        const expiring = await createJob(server, owner.token, company.id, {
          title: 'Expiring Soon',
          accepts_applications: true,
          expires_at: new Date(clock().getTime() + DAY).toISOString(),
        });
        clock.advance(2 * DAY);
        const freshApplicant = await loginUser(server, applicant.email);
        expect(
          (await server.request('POST', `/v1/jobs/${expiring.id}/applications`, {
            token: freshApplicant.token,
          })).status,
        ).toBe(409);

        // Unknown job is 404.
        expect(
          (await server.request('POST', '/v1/jobs/00000000-0000-4000-8000-000000000000/applications', {
            token: freshApplicant.token,
          })).status,
        ).toBe(404);
      },
      { clock },
    );
  });

  it('manages the application lifecycle, status filters and hidden-job visibility', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const applicant = await registerUser(server, 'applicant@example.com');
      const second = await registerUser(server, 'second@example.com');
      const stranger = await registerUser(server, 'stranger@example.com');
      const admin = await registerUser(server, 'admin@example.com');
      await makeAdmin(server, admin);
      const company = await createCompany(server, owner.token, 'Acme');
      const job = await createJob(server, owner.token, company.id, {
        title: 'Open Role',
        accepts_applications: true,
      });

      for (const user of [applicant, second]) {
        await server.request('PUT', '/v1/me/candidate-profile', { token: user.token, body: profileBody() });
        await server.request('POST', `/v1/jobs/${job.id}/applications`, { token: user.token });
      }

      const mine = await server.request('GET', '/v1/me/applications', { token: applicant.token });
      expect(mine.status).toBe(200);
      expect(mine.body.data).toHaveLength(1);
      const applicantApp = mine.body.data[0];

      const list = await server.request('GET', `/v1/jobs/${job.id}/applications`, { token: owner.token });
      expect(list.status).toBe(200);
      expect(list.body.data).toHaveLength(2);
      const secondApp = list.body.data.find((a: { applicant_user_id: string }) => a.applicant_user_id === second.id);

      // Non-members cannot list or see the job's applications.
      expect((await server.request('GET', `/v1/jobs/${job.id}/applications`)).status).toBe(401);
      expect(
        (await server.request('GET', `/v1/jobs/${job.id}/applications`, { token: stranger.token })).status,
      ).toBe(403);
      expect(
        (await server.request('GET', `/v1/jobs/${job.id}/applications?status=nope`, { token: owner.token })).status,
      ).toBe(422);

      // Withdraw: applicant only, from submitted only, final.
      expect(
        (await server.request('POST', `/v1/applications/${applicantApp.id}/withdraw`, { token: owner.token })).status,
      ).toBe(404);
      expect(
        (await server.request('POST', `/v1/applications/${applicantApp.id}/withdraw`, { token: stranger.token })).status,
      ).toBe(404);
      const withdrawn = await server.request('POST', `/v1/applications/${applicantApp.id}/withdraw`, {
        token: applicant.token,
      });
      expect(withdrawn.status).toBe(200);
      expect(withdrawn.body.status).toBe('withdrawn');
      expect(
        (await server.request('POST', `/v1/applications/${applicantApp.id}/withdraw`, { token: applicant.token })).status,
      ).toBe(409);
      expect(
        (await server.request('PATCH', `/v1/applications/${applicantApp.id}`, {
          token: owner.token,
          body: { status: 'rejected' },
        })).status,
      ).toBe(409);

      // Re-apply is refused even after withdrawal.
      expect(
        (await server.request('POST', `/v1/jobs/${job.id}/applications`, { token: applicant.token })).status,
      ).toBe(409);

      // Status filters.
      const withdrawnList = await server.request('GET', `/v1/jobs/${job.id}/applications?status=withdrawn`, {
        token: owner.token,
      });
      expect(withdrawnList.body.data.map((a: { id: string }) => a.id)).toEqual([applicantApp.id]);

      // Reject / hire.
      expect(
        (await server.request('PATCH', `/v1/applications/${secondApp.id}`, {
          token: owner.token,
          body: { status: 'submitted' },
        })).status,
      ).toBe(422);
      const hired = await server.request('PATCH', `/v1/applications/${secondApp.id}`, {
        token: owner.token,
        body: { status: 'hired' },
      });
      expect(hired.status).toBe(200);
      expect(hired.body.status).toBe('hired');
      expect(
        (await server.request('PATCH', `/v1/applications/${secondApp.id}`, {
          token: owner.token,
          body: { status: 'rejected' },
        })).status,
      ).toBe(409);

      // Hidden job: Company loses access (even list), applicant still sees theirs.
      await server.request('POST', `/v1/admin/jobs/${job.id}/hide`, { token: admin.token });
      expect(
        (await server.request('GET', `/v1/jobs/${job.id}/applications`, { token: owner.token })).status,
      ).toBe(404);
      expect(
        (await server.request('GET', `/v1/applications/${secondApp.id}`, { token: owner.token })).status,
      ).toBe(404);
      expect(
        (await server.request('PATCH', `/v1/applications/${secondApp.id}`, {
          token: owner.token,
          body: { status: 'rejected' },
        })).status,
      ).toBe(404);
      const mineHidden = await server.request('GET', '/v1/me/applications', { token: second.token });
      expect(mineHidden.status).toBe(200);
      expect(mineHidden.body.data[0].job.status).toBe('hidden');
      expect(
        (await server.request('GET', `/v1/applications/${secondApp.id}`, { token: second.token })).status,
      ).toBe(200);

      // Restore returns access.
      await server.request('POST', `/v1/admin/jobs/${job.id}/restore`, { token: admin.token });
      expect(
        (await server.request('GET', `/v1/applications/${secondApp.id}`, { token: owner.token })).status,
      ).toBe(200);

      // Closed and expired statuses appear in the embedded job summary for the applicant.
      await server.request('POST', `/v1/jobs/${job.id}/close`, { token: owner.token });
      const closedView = await server.request('GET', '/v1/me/applications', { token: second.token });
      expect(closedView.body.data[0].job.status).toBe('closed');
    });
  });

  it('cascades application data on account and company deletion', async () => {
    await withServer(async (server) => {
      const owner = await registerUser(server, 'owner@example.com');
      const applicant = await registerUser(server, 'applicant@example.com');
      const company = await createCompany(server, owner.token, 'Acme');
      const job = await createJob(server, owner.token, company.id, {
        title: 'Open Role',
        accepts_applications: true,
      });
      await server.request('PUT', '/v1/me/candidate-profile', { token: applicant.token, body: profileBody() });
      await server.request('POST', `/v1/jobs/${job.id}/applications`, { token: applicant.token });

      // Account deletion removes candidate profile and applications.
      const deleted = await server.request('DELETE', '/v1/me', {
        token: applicant.token,
        body: { password: applicant.password },
      });
      expect(deleted.status).toBe(204);
      const listAfterAccount = await server.request('GET', `/v1/jobs/${job.id}/applications`, { token: owner.token });
      expect(listAfterAccount.body.data).toEqual([]);

      // Company deletion removes Jobs, and with them Applications.
      const applicant2 = await registerUser(server, 'applicant2@example.com');
      await server.request('PUT', '/v1/me/candidate-profile', { token: applicant2.token, body: profileBody() });
      const applied = await server.request('POST', `/v1/jobs/${job.id}/applications`, { token: applicant2.token });
      expect(applied.status).toBe(201);
      const companyDeleted = await server.request('DELETE', `/v1/companies/${company.id}`, { token: owner.token });
      expect(companyDeleted.status).toBe(204);
      const mine = await server.request('GET', '/v1/me/applications', { token: applicant2.token });
      expect(mine.body.data).toEqual([]);
      expect(
        (await server.request('GET', `/v1/applications/${applied.body.id}`, { token: applicant2.token })).status,
      ).toBe(404);
    });
  });
});
