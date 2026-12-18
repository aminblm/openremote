import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { api } from './handlers';
import { server } from './server';
import {
  baseUser,
  candidateProfile,
  ids,
  makeApplication,
  makeJob,
} from './fixtures';
import { renderApp } from './utils';

describe('account', () => {
  it('resends verification email for unverified users', async () => {
    const unverified = { ...baseUser, email_verified: false };
    const authHeaders: Array<string | null> = [];
    server.use(
      http.post(api('/v1/auth/verify-email/resend'), ({ request }) => {
        authHeaders.push(request.headers.get('authorization'));
        return HttpResponse.json({ accepted: true }, { status: 202 });
      }),
    );
    const user = userEvent.setup();
    renderApp('/account', unverified);

    expect(await screen.findByRole('heading', { name: 'Account' })).toBeInTheDocument();
    expect(await screen.findByText('Not verified')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resend verification email' }));
    expect(await screen.findByText(/Verification email sent/)).toBeInTheDocument();
    expect(authHeaders).toEqual(['Bearer access-token']);
  });

  it('creates and revokes personal API tokens', async () => {
    let tokens: Array<{
      id: string;
      name: string;
      token_prefix: string;
      last_used_at: string | null;
      created_at: string;
    }> = [
      {
        id: ids.token,
        name: 'Existing token',
        token_prefix: 'or_old',
        last_used_at: null,
        created_at: '2026-02-01T10:00:00.000Z',
      },
    ];
    const created = {
      id: '12121212-1212-4121-8121-121212121212',
      name: 'CI script',
      token: 'or_secret_plaintext_value',
      token_prefix: 'or_sec',
      last_used_at: null,
      created_at: '2026-03-01T10:00:00.000Z',
    };
    let postedBody: unknown = null;
    server.use(
      http.get(api('/v1/me/api-tokens'), () => HttpResponse.json({ data: tokens })),
      http.post(api('/v1/me/api-tokens'), async ({ request }) => {
        postedBody = await request.json();
        tokens = [{ ...created }, ...tokens];
        return HttpResponse.json(created, { status: 201 });
      }),
      http.delete(api('/v1/me/api-tokens/:tokenId'), ({ params }) => {
        tokens = tokens.filter((token) => token.id !== params.tokenId);
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const user = userEvent.setup();
    renderApp('/account', baseUser);
    expect(await screen.findByText('Existing token')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Token name'), 'CI script');
    await user.click(screen.getByRole('button', { name: 'Create token' }));
    expect(await screen.findByTestId('created-token')).toHaveTextContent('or_secret_plaintext_value');
    expect(postedBody).toEqual({ name: 'CI script' });

    const newTokenItem = screen.getByText('CI script').closest('li')!;
    await user.click(within(newTokenItem).getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(screen.queryByText('CI script')).not.toBeInTheDocument());
    expect(screen.queryByTestId('created-token')).not.toBeInTheDocument();
    expect(screen.getByText('Existing token')).toBeInTheDocument();
  });

  it('deletes the account with password confirmation', async () => {
    let deleteBody: unknown = null;
    server.use(
      http.delete(api('/v1/me'), async ({ request }) => {
        deleteBody = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderApp('/account', baseUser);
    await screen.findByRole('heading', { name: 'Account' });
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Password'), 'my-password');
    await user.click(within(dialog).getByRole('button', { name: 'Delete account' }));

    expect(await screen.findByRole('heading', { name: 'Remote jobs' })).toBeInTheDocument();
    expect(deleteBody).toEqual({ password: 'my-password' });
    expect(localStorage.getItem('openremote.refresh_token')).toBeNull();
  });

  it('removes a saved job from the saved list', async () => {
    let saved = [makeJob()];
    let deletedPath: string | null = null;
    server.use(
      http.get(api('/v1/me/saved-jobs'), () => HttpResponse.json({ data: saved })),
      http.delete(api('/v1/me/saved-jobs/:jobId'), ({ request }) => {
        deletedPath = new URL(request.url).pathname;
        saved = [];
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderApp('/saved-jobs', baseUser);
    expect(await screen.findByRole('heading', { name: 'Senior TypeScript Engineer' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Unsave Senior TypeScript Engineer' }));
    expect(await screen.findByRole('heading', { name: 'No saved jobs yet' })).toBeInTheDocument();
    expect(deletedPath).toBe(`/v1/me/saved-jobs/${ids.job}`);
  });

  it('creates a candidate profile, dedupes skills and returns to the apply page', async () => {
    let putBody: unknown = null;
    let savedProfile: typeof candidateProfile | null = null;
    server.use(
      http.get(api('/v1/jobs/:jobId'), () =>
        HttpResponse.json(makeJob({ accepts_applications: true, apply_url: null })),
      ),
      http.get(api('/v1/me/candidate-profile'), () =>
        savedProfile
          ? HttpResponse.json(savedProfile)
          : HttpResponse.json({ title: 'Not Found', status: 404, detail: 'No profile' }, { status: 404 }),
      ),
      http.put(api('/v1/me/candidate-profile'), async ({ request }) => {
        putBody = await request.json();
        savedProfile = candidateProfile;
        return HttpResponse.json(candidateProfile);
      }),
    );
    const user = userEvent.setup();
    renderApp(`/account/profile?returnTo=/jobs/${ids.job}/apply`, baseUser);

    expect(await screen.findByRole('heading', { name: 'Create your candidate profile' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Display name'), 'Ada Lovelace');
    await user.type(screen.getByLabelText('Headline'), 'Senior backend engineer');
    await user.type(screen.getByLabelText('Skills'), 'TypeScript, typescript, PostgreSQL');
    await user.type(screen.getByLabelText('Website'), 'https://ada.example.com');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));

    expect(await screen.findByRole('heading', { name: 'Apply for Senior TypeScript Engineer' })).toBeInTheDocument();
    expect(putBody).toEqual({
      display_name: 'Ada Lovelace',
      headline: 'Senior backend engineer',
      summary: null,
      skills: ['TypeScript', 'PostgreSQL'],
      website_url: 'https://ada.example.com',
      linkedin_url: null,
      github_url: null,
    });
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
  });
});

describe('applications as a candidate', () => {
  it('applies to a job with a cover letter', async () => {
    let applyBody: unknown = null;
    const application = makeApplication();
    server.use(
      http.get(api('/v1/jobs/:jobId'), () =>
        HttpResponse.json(makeJob({ accepts_applications: true, apply_url: null })),
      ),
      http.get(api('/v1/me/candidate-profile'), () => HttpResponse.json(candidateProfile)),
      http.post(api('/v1/jobs/:jobId/applications'), async ({ request }) => {
        applyBody = await request.json();
        return HttpResponse.json(application, { status: 201 });
      }),
      http.get(api('/v1/me/applications'), () => HttpResponse.json({ data: [application] })),
    );
    const user = userEvent.setup();
    renderApp(`/jobs/${ids.job}/apply`, baseUser);

    expect(await screen.findByRole('heading', { name: 'Apply for Senior TypeScript Engineer' })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Cover letter/), 'I would love to work on this.');
    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByRole('heading', { name: 'My applications' })).toBeInTheDocument();
    expect(await screen.findByTestId('application-card')).toHaveTextContent('Submitted');
    expect(applyBody).toEqual({ cover_letter: 'I would love to work on this.' });
  });

  it('explains when a candidate profile is required before applying', async () => {
    server.use(
      http.get(api('/v1/jobs/:jobId'), () =>
        HttpResponse.json(makeJob({ accepts_applications: true, apply_url: null })),
      ),
    );
    renderApp(`/jobs/${ids.job}/apply`, baseUser);
    expect(await screen.findByText(/You need a candidate profile before applying/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit application' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Create your candidate profile' })).toHaveAttribute(
      'href',
      `/account/profile?returnTo=${encodeURIComponent(`/jobs/${ids.job}/apply`)}`,
    );
  });

  it('shows a conflict from the API when already applied', async () => {
    server.use(
      http.get(api('/v1/jobs/:jobId'), () =>
        HttpResponse.json(makeJob({ accepts_applications: true, apply_url: null })),
      ),
      http.get(api('/v1/me/candidate-profile'), () => HttpResponse.json(candidateProfile)),
      http.post(api('/v1/jobs/:jobId/applications'), () =>
        HttpResponse.json(
          { title: 'Conflict', status: 409, detail: 'You have already applied for this job' },
          { status: 409 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/jobs/${ids.job}/apply`, baseUser);
    await screen.findByRole('heading', { name: 'Apply for Senior TypeScript Engineer' });
    await user.click(screen.getByRole('button', { name: 'Submit application' }));
    expect(await screen.findByText('You have already applied for this job')).toBeInTheDocument();
  });

  it('lists my applications and allows withdrawing a submitted one', async () => {
    const submitted = makeApplication();
    const hired = makeApplication({
      id: '34343434-3434-4343-8343-343434343434',
      status: 'hired',
      job: { ...submitted.job, id: ids.otherJob, title: 'Product Designer' },
    });
    let applications = [hired, submitted];
    let withdrawnPath: string | null = null;
    server.use(
      http.get(api('/v1/me/applications'), () => HttpResponse.json({ data: applications })),
      http.post(api('/v1/applications/:applicationId/withdraw'), ({ request, params }) => {
        withdrawnPath = new URL(request.url).pathname;
        applications = applications.map((app) =>
          app.id === params.applicationId ? { ...app, status: 'withdrawn' as const } : app,
        );
        return HttpResponse.json({ ...submitted, status: 'withdrawn' });
      }),
    );
    const user = userEvent.setup();
    renderApp('/account/applications', baseUser);

    const cards = await screen.findAllByTestId('application-card');
    expect(cards).toHaveLength(2);
    expect(screen.getByText('Hired')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Product Designer' })).toHaveAttribute('href', `/jobs/${ids.otherJob}`);

    await user.click(screen.getByRole('button', { name: 'Withdraw application' }));
    await waitFor(() => expect(screen.getByText('Withdrawn')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Withdraw application' })).not.toBeInTheDocument();
    expect(withdrawnPath).toBe(`/v1/applications/${ids.application}/withdraw`);
  });
});
