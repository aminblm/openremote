import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { api } from './handlers';
import { server } from './server';
import { baseCompany, baseUser, ids, makeJob, members, myCompany } from './fixtures';
import { renderApp } from './utils';

function jobCard(title: string): HTMLElement {
  const article = screen.getByText(title).closest('article');
  if (!article) throw new Error(`No card found for ${title}`);
  return article;
}

describe('company console', () => {
  it('lists my companies and creates a new one', async () => {
    const newId = '56565656-5656-4565-8565-565656565656';
    const newCompany = { ...baseCompany, id: newId, name: 'New Co', website: 'https://new.example.com' };
    let companies = [myCompany];
    let postedBody: unknown = null;
    server.use(
      http.get(api('/v1/me/companies'), () => HttpResponse.json({ data: companies })),
      http.post(api('/v1/companies'), async ({ request }) => {
        postedBody = await request.json();
        companies = [...companies, { ...newCompany, role: 'owner' }];
        return HttpResponse.json(newCompany, { status: 201 });
      }),
      http.get(api('/v1/companies/:companyId'), () => HttpResponse.json(newCompany)),
      http.get(api('/v1/companies/:companyId/manage/jobs'), () => HttpResponse.json({ data: [] })),
    );

    const user = userEvent.setup();
    renderApp('/console', baseUser);

    expect(await screen.findByTestId('my-company-card')).toHaveTextContent('Acme Remote');
    expect(screen.getByText('owner')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Company name'), 'New Co');
    await user.type(screen.getByLabelText(/Website/), 'https://new.example.com');
    await user.click(screen.getByRole('button', { name: 'Create Company' }));

    expect(await screen.findByRole('heading', { name: 'Jobs' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'New Co' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'No Jobs yet' })).toBeInTheDocument();
    expect(postedBody).toEqual({ name: 'New Co', website: 'https://new.example.com' });
  });

  it('filters console jobs by status in the URL and shows the right actions per status', async () => {
    const jobs = [
      makeJob({ id: 'a0000000-0000-4000-8000-000000000001', title: 'Draft Job', status: 'draft' }),
      makeJob({ id: 'a0000000-0000-4000-8000-000000000002', title: 'Published Job', status: 'published' }),
      makeJob({
        id: 'a0000000-0000-4000-8000-000000000003',
        title: 'Featured Job',
        status: 'published',
        featured: true,
        featured_until: '2026-12-25T00:00:00.000Z',
      }),
      makeJob({ id: 'a0000000-0000-4000-8000-000000000004', title: 'Expired Job', status: 'expired' }),
      makeJob({ id: 'a0000000-0000-4000-8000-000000000005', title: 'Closed Job', status: 'closed' }),
      makeJob({ id: 'a0000000-0000-4000-8000-000000000006', title: 'Hidden Job', status: 'hidden' }),
    ];
    const actions: string[] = [];
    server.use(
      http.get(api('/v1/companies/:companyId/manage/jobs'), () => HttpResponse.json({ data: jobs })),
      http.post(api('/v1/jobs/:jobId/:action'), ({ request }) => {
        const url = new URL(request.url);
        actions.push(url.pathname);
        const job = jobs.find((j) => url.pathname.includes(j.id))!;
        return HttpResponse.json(job);
      }),
    );

    const user = userEvent.setup();
    renderApp(`/console/${ids.company}/jobs?status=draft`, baseUser);

    // Only the draft card is visible for ?status=draft.
    const draftCard = await screen.findByTestId('console-job-card');
    expect(draftCard).toHaveTextContent('Draft Job');
    expect(screen.queryByText('Published Job')).not.toBeInTheDocument();
    expect(within(draftCard).getByRole('button', { name: 'Publish' })).toBeInTheDocument();
    expect(within(draftCard).getByRole('link', { name: 'Edit' })).toHaveAttribute(
      'href',
      `/console/${ids.company}/jobs/a0000000-0000-4000-8000-000000000001/edit`,
    );
    expect(within(draftCard).getByRole('link', { name: 'Applicants' })).toHaveAttribute(
      'href',
      `/console/${ids.company}/jobs/a0000000-0000-4000-8000-000000000001/applications`,
    );

    // Switching tabs updates visible jobs through the URL-backed filter.
    await user.click(screen.getByRole('button', { name: 'All' }));
    expect(await screen.findByText('Published Job')).toBeInTheDocument();
    expect(screen.getAllByTestId('console-job-card')).toHaveLength(6);

    const published = jobCard('Published Job');
    expect(within(published).getByRole('button', { name: 'Feature' })).toBeInTheDocument();
    expect(within(published).getByRole('button', { name: 'Close' })).toBeInTheDocument();
    expect(within(published).queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();

    const featured = jobCard('Featured Job');
    expect(within(featured).getByText('Featured')).toBeInTheDocument();
    expect(within(featured).getByRole('button', { name: 'Unfeature' })).toBeInTheDocument();
    expect(within(featured).queryByRole('button', { name: 'Feature' })).not.toBeInTheDocument();

    const expired = jobCard('Expired Job');
    expect(within(expired).getByRole('button', { name: 'Publish' })).toBeInTheDocument();
    expect(within(expired).getByRole('link', { name: 'Edit' })).toBeInTheDocument();

    const closed = jobCard('Closed Job');
    expect(within(closed).getByRole('link', { name: 'Edit' })).toBeInTheDocument();
    expect(within(closed).queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    expect(within(closed).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();

    const hidden = jobCard('Hidden Job');
    expect(within(hidden).getByText(/hidden by an Admin and is read-only/)).toBeInTheDocument();
    expect(within(hidden).queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
    expect(within(hidden).queryByRole('link', { name: 'Applicants' })).not.toBeInTheDocument();
    expect(within(hidden).queryByRole('button')).not.toBeInTheDocument();

    // Feature and Close actions hit the API after confirmation.
    await user.click(within(published).getByRole('button', { name: 'Feature' }));
    await waitFor(() => expect(actions).toContain('/v1/jobs/a0000000-0000-4000-8000-000000000002/feature'));

    await user.click(within(published).getByRole('button', { name: 'Close' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/removes it from public search/);
    await user.click(within(dialog).getByRole('button', { name: 'Close job' }));
    await waitFor(() => expect(actions).toContain('/v1/jobs/a0000000-0000-4000-8000-000000000002/close'));

    // Status chips stay reflected in the tab state.
    await user.click(screen.getByRole('button', { name: 'Hidden' }));
    expect(await screen.findByTestId('console-job-card')).toHaveTextContent('Hidden Job');
    expect(screen.queryByText('Published Job')).not.toBeInTheDocument();
  });
});

describe('job form', () => {
  it('creates a draft with accepts_applications and normalized tags', async () => {
    let postedBody: Record<string, unknown> | null = null;
    server.use(
      http.post(api('/v1/companies/:companyId/jobs'), async ({ request }) => {
        postedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(makeJob({ status: 'draft' }), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/console/${ids.company}/jobs/new`, baseUser);

    await screen.findByRole('heading', { name: 'New Job' });
    await user.type(screen.getByLabelText('Title'), 'New Remote Role');
    await user.type(screen.getByLabelText('Description'), 'A great remote job.');
    await user.type(screen.getByLabelText('Tags'), 'TypeScript, remote, typescript');
    await user.click(screen.getByRole('checkbox', { name: /Accept applications on openremote/ }));
    await user.type(screen.getByLabelText(/Apply URL/), 'https://acme.example.com/new-role');
    await user.click(screen.getByRole('button', { name: 'Save as draft' }));

    await waitFor(() => expect(postedBody).not.toBeNull());
    expect(postedBody).toMatchObject({
      title: 'New Remote Role',
      description: 'A great remote job.',
      remote_type: 'fully_remote',
      employment_type: 'full_time',
      location_restriction: 'worldwide',
      salary: null,
      seniority: null,
      tags: ['typescript', 'remote'],
      accepts_applications: true,
      apply_url: 'https://acme.example.com/new-role',
      status: 'draft',
    });
    expect(await screen.findByRole('heading', { name: 'Jobs' })).toBeInTheDocument();
  });

  it('publishes a job with an apply email target', async () => {
    let postedBody: Record<string, unknown> | null = null;
    server.use(
      http.post(api('/v1/companies/:companyId/jobs'), async ({ request }) => {
        postedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(makeJob(), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/console/${ids.company}/jobs/new`, baseUser);
    await screen.findByRole('heading', { name: 'New Job' });
    await user.type(screen.getByLabelText('Title'), 'Published Role');
    await user.type(screen.getByLabelText('Description'), 'Published description.');
    await user.type(screen.getByLabelText(/Apply email/), 'jobs@acme.example.com');
    await user.click(screen.getByRole('button', { name: 'Publish' }));

    await waitFor(() => expect(postedBody).not.toBeNull());
    expect(postedBody).toMatchObject({
      title: 'Published Role',
      apply_email: 'jobs@acme.example.com',
      accepts_applications: false,
      status: 'published',
    });
    expect(postedBody).not.toHaveProperty('apply_url');
  });

  it('shows server field errors on create', async () => {
    server.use(
      http.post(api('/v1/companies/:companyId/jobs'), () =>
        HttpResponse.json(
          {
            title: 'Validation failed',
            status: 422,
            errors: [{ path: 'title', message: 'must be at most 200 characters' }],
          },
          { status: 422 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/console/${ids.company}/jobs/new`, baseUser);
    await screen.findByRole('heading', { name: 'New Job' });
    await user.type(screen.getByLabelText('Title'), 'Bad title');
    await user.type(screen.getByLabelText('Description'), 'Description');
    await user.type(screen.getByLabelText(/Apply email/), 'jobs@acme.example.com');
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText('must be at most 200 characters')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'New Job' })).toBeInTheDocument();
  });

  it('edits a job and omits expires_at when unchanged', async () => {
    let patchBody: Record<string, unknown> | null = null;
    server.use(
      http.patch(api('/v1/jobs/:jobId'), async ({ request }) => {
        patchBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(makeJob({ title: 'Updated title' }));
      }),
    );
    const user = userEvent.setup();
    renderApp(`/console/${ids.company}/jobs/${ids.job}/edit`, baseUser);

    const titleInput = await screen.findByLabelText('Title');
    expect(titleInput).toHaveValue('Senior TypeScript Engineer');
    await user.clear(titleInput);
    await user.type(titleInput, 'Updated title');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(patchBody).not.toBeNull());
    expect(patchBody).toMatchObject({
      title: 'Updated title',
      accepts_applications: false,
      apply_url: 'https://acme.example.com/apply',
      apply_email: null,
    });
    expect(patchBody).not.toHaveProperty('expires_at');
    expect(await screen.findByRole('heading', { name: 'Jobs' })).toBeInTheDocument();
  });

  it('sends expires_at on edit only when the expiry field changed', async () => {
    let patchBody: Record<string, unknown> | null = null;
    server.use(
      http.patch(api('/v1/jobs/:jobId'), async ({ request }) => {
        patchBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(makeJob());
      }),
    );
    const user = userEvent.setup();
    renderApp(`/console/${ids.company}/jobs/${ids.job}/edit`, baseUser);

    const expiresInput = await screen.findByLabelText(/Expires at/);
    fireEvent.change(expiresInput, { target: { value: '2027-02-01T10:30' } });
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(patchBody).not.toBeNull());
    expect(typeof patchBody!.expires_at).toBe('string');
    expect(new Date(patchBody!.expires_at as string).getFullYear()).toBe(2027);
  });

  it('renders a hidden job as read-only', async () => {
    server.use(
      http.get(api('/v1/jobs/:jobId'), () => HttpResponse.json(makeJob({ status: 'hidden' }))),
    );
    renderApp(`/console/${ids.company}/jobs/${ids.job}/edit`, baseUser);
    expect(await screen.findByText(/hidden by an Admin and is read-only/)).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toBeDisabled();
    expect(screen.getByLabelText('Description')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });
});

describe('company profile and members', () => {
  it('allows owners to update the company profile and delete the company', async () => {
    let patchBody: unknown = null;
    let deleted = false;
    server.use(
      http.patch(api('/v1/companies/:companyId'), async ({ request }) => {
        patchBody = await request.json();
        return HttpResponse.json({ ...baseCompany, name: 'Acme Updated', website: null });
      }),
      http.delete(api('/v1/companies/:companyId'), () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/console/${ids.company}/profile`, baseUser);

    const nameInput = await screen.findByLabelText('Company name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Acme Updated');
    await user.clear(screen.getByLabelText('Website'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(patchBody).toEqual({ name: 'Acme Updated', website: null, logo_url: null }));

    await user.click(screen.getByRole('button', { name: 'Delete Company' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete Company' }));
    await waitFor(() => expect(deleted).toBe(true));
    expect(await screen.findByRole('heading', { name: 'Company console' })).toBeInTheDocument();
  });

  it('shows the company profile read-only for members', async () => {
    server.use(
      http.get(api('/v1/me/companies'), () => HttpResponse.json({ data: [{ ...myCompany, role: 'member' }] })),
    );
    renderApp(`/console/${ids.company}/profile`, baseUser);
    expect(await screen.findByText(/Only Company owners can edit this profile/)).toBeInTheDocument();
    expect(screen.getByLabelText('Company name')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Company' })).not.toBeInTheDocument();
  });

  it('lets an owner add, remove, and transfer ownership to members', async () => {
    const calls: Array<{ method: string; path: string; body: unknown }> = [];
    server.use(
      http.post(api('/v1/companies/:companyId/members'), async ({ request }) => {
        calls.push({ method: 'POST', path: new URL(request.url).pathname, body: await request.json() });
        return HttpResponse.json(
          { user_id: '77777777-7777-4777-8777-777777777777', email: 'new@example.com', role: 'owner', created_at: '2026-03-01T10:00:00.000Z' },
          { status: 201 },
        );
      }),
      http.delete(api('/v1/companies/:companyId/members/:userId'), ({ request }) => {
        calls.push({ method: 'DELETE', path: new URL(request.url).pathname, body: null });
        return new HttpResponse(null, { status: 204 });
      }),
      http.post(api('/v1/companies/:companyId/transfer-ownership'), async ({ request }) => {
        calls.push({ method: 'POST', path: new URL(request.url).pathname, body: await request.json() });
        return HttpResponse.json({ ok: true });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/console/${ids.company}/members`, baseUser);

    expect(await screen.findByText('grace@example.com')).toBeInTheDocument();
    // The sole owner cannot leave.
    const selfRow = screen.getAllByRole('listitem').find((li) => within(li).queryByText('ada@example.com'))!;
    expect(selfRow).toBeDefined();
    expect(within(selfRow).getByRole('button', { name: 'Leave Company' })).toBeDisabled();

    await user.type(screen.getByLabelText('Email'), 'new@example.com');
    await user.selectOptions(screen.getByLabelText('Role'), 'owner');
    await user.click(screen.getByRole('button', { name: 'Add member' }));
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(calls[0]).toEqual({
      method: 'POST',
      path: `/v1/companies/${ids.company}/members`,
      body: { email: 'new@example.com', role: 'owner' },
    });

    const graceRow = screen.getAllByRole('listitem').find((li) => within(li).queryByText('grace@example.com'))!;
    await user.click(within(graceRow).getByRole('button', { name: 'Transfer ownership' }));
    let dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Transfer ownership' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'POST',
        path: `/v1/companies/${ids.company}/transfer-ownership`,
        body: { user_id: ids.otherUser },
      }),
    );

    const graceRowAfter = screen.getAllByRole('listitem').find((li) => within(li).queryByText('grace@example.com'))!;
    await user.click(within(graceRowAfter).getByRole('button', { name: 'Remove' }));
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Remove member' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'DELETE',
        path: `/v1/companies/${ids.company}/members/${ids.otherUser}`,
        body: null,
      }),
    );
  });

  it('allows a member to leave the company and hides owner-only controls', async () => {
    server.use(
      http.get(api('/v1/me/companies'), () =>
        HttpResponse.json({
          data: [{ ...myCompany, role: 'member' }],
        }),
      ),
      http.delete(api('/v1/companies/:companyId/members/me'), () => new HttpResponse(null, { status: 204 })),
    );
    const user = userEvent.setup();
    renderApp(`/console/${ids.company}/members`, { ...baseUser, id: ids.otherUser, email: 'grace@example.com' });

    expect(await screen.findByRole('heading', { name: 'Members' })).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getAllByRole('listitem').some((li) => within(li).queryByText('grace@example.com')),
      ).toBe(true),
    );
    expect(screen.queryByRole('button', { name: 'Add member' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Transfer ownership' })).not.toBeInTheDocument();
    expect(screen.getByText(/Only Company owners can add or remove members/)).toBeInTheDocument();
    expect(members).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Leave Company' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Leave Company' }));
    expect(await screen.findByRole('heading', { name: 'Company console' })).toBeInTheDocument();
  });
});
