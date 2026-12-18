import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { api } from './handlers';
import { server } from './server';
import { adminUser, adminUsers, baseUser, ids, report } from './fixtures';
import { renderApp } from './utils';

describe('admin access', () => {
  it('shows Not Found to non-admin users on admin routes', async () => {
    renderApp('/admin/reports', baseUser);
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('redirects anonymous visitors to login', async () => {
    renderApp('/admin/users', null);
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
});

describe('admin reports', () => {
  it('filters reports by status tabs and resolves, dismisses, hides and restores jobs independently', async () => {
    const requested: string[] = [];
    const calls: Array<{ method: string; path: string; body: unknown }> = [];
    const reports = [
      report,
      {
        ...report,
        id: 'abababab-abab-4bab-8bab-abababababab',
        status: 'resolved' as const,
        job: { ...report.job, hidden: true },
        resolved_at: '2026-03-04T10:00:00.000Z',
        reporter: null,
      },
    ];
    server.use(
      http.get(api('/v1/admin/reports'), ({ request }) => {
        const url = new URL(request.url);
        const status = url.searchParams.get('status') ?? 'open';
        requested.push(status);
        const data =
          status === 'all' ? reports : reports.filter((r) => (status === 'open' ? r.status === 'open' : r.status === status));
        return HttpResponse.json({ data });
      }),
      http.patch(api('/v1/admin/reports/:reportId'), async ({ request }) => {
        calls.push({ method: 'PATCH', path: new URL(request.url).pathname, body: await request.json() });
        return HttpResponse.json({ ...report, status: 'resolved' });
      }),
      http.post(api('/v1/admin/jobs/:jobId/:action'), ({ request }) => {
        calls.push({ method: 'POST', path: new URL(request.url).pathname, body: null });
        return HttpResponse.json({ ok: true });
      }),
    );
    const user = userEvent.setup();
    renderApp('/admin/reports', adminUser);

    expect(await screen.findByRole('heading', { name: 'Admin' })).toBeInTheDocument();
    await waitFor(() => expect(requested).toEqual(['open']));
    const card = await screen.findByTestId('report-card');
    expect(card).toHaveTextContent('Senior TypeScript Engineer');
    expect(card).toHaveTextContent('Acme Remote');
    expect(card).toHaveTextContent('Spam');
    expect(card).toHaveTextContent('Looks like a duplicate post.');
    expect(within(card).getByRole('link', { name: 'grace@example.com' })).toHaveAttribute(
      'href',
      '/admin/users?email=grace%40example.com',
    );

    await user.click(within(card).getByRole('button', { name: 'Resolve' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'PATCH',
        path: `/v1/admin/reports/${ids.report}`,
        body: { status: 'resolved' },
      }),
    );

    await user.click(within(card).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'PATCH',
        path: `/v1/admin/reports/${ids.report}`,
        body: { status: 'dismissed' },
      }),
    );

    await user.click(within(card).getByRole('button', { name: /Hide job/ }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'POST',
        path: `/v1/admin/jobs/${ids.job}/hide`,
        body: null,
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Resolved' }));
    await waitFor(() => expect(requested[requested.length - 1]).toBe('resolved'));
    const resolvedCard = await screen.findByTestId('report-card');
    expect(resolvedCard).toHaveTextContent('Hidden');
    expect(resolvedCard).toHaveTextContent('a deleted User');
    expect(within(resolvedCard).queryByRole('button', { name: 'Resolve' })).not.toBeInTheDocument();
    await user.click(within(resolvedCard).getByRole('button', { name: /Restore job/ }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        method: 'POST',
        path: `/v1/admin/jobs/${ids.job}/restore`,
        body: null,
      }),
    );
  });

  it('shows the empty state for open reports and the reporter link navigates to filtered users', async () => {
    const userRequests: URL[] = [];
    server.use(
      http.get(api('/v1/admin/users'), ({ request }) => {
        const url = new URL(request.url);
        userRequests.push(url);
        return HttpResponse.json({
          data: [adminUsers[2]!],
          pagination: { total: 1, limit: 20, offset: 0 },
        });
      }),
    );
    const user = userEvent.setup();
    const { unmount } = renderApp('/admin/reports', adminUser);
    expect(await screen.findByRole('heading', { name: 'No open reports' })).toBeInTheDocument();
    unmount();

    let reports = [report];
    server.use(
      http.get(api('/v1/admin/reports'), () => HttpResponse.json({ data: reports })),
    );
    renderApp('/admin/reports', adminUser);
    const link = await screen.findByRole('link', { name: 'grace@example.com' });
    await user.click(link);
    expect(await screen.findByRole('heading', { name: 'Admin' })).toBeInTheDocument();
    await waitFor(() => expect(userRequests.length).toBeGreaterThan(0));
    expect(userRequests[0]!.searchParams.get('email')).toBe('grace@example.com');
    expect(userRequests[0]!.searchParams.get('limit')).toBe('20');
    expect(userRequests[0]!.searchParams.get('offset')).toBe('0');
    expect(reports).toHaveLength(1);
  });
});

describe('admin users', () => {
  it('searches by email, filters by status and suspends or unsuspends users while disabling self', async () => {
    const requests: URL[] = [];
    const actions: string[] = [];
    let users = adminUsers;
    server.use(
      http.get(api('/v1/admin/users'), ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        const email = (url.searchParams.get('email') ?? '').toLowerCase();
        const suspended = url.searchParams.get('suspended');
        const data = users.filter(
          (u) =>
            (!email || u.email.toLowerCase().includes(email)) &&
            (suspended === null || String(u.suspended) === suspended),
        );
        return HttpResponse.json({
          data,
          pagination: { total: data.length, limit: 20, offset: Number(url.searchParams.get('offset') ?? '0') },
        });
      }),
      http.post(api('/v1/admin/users/:userId/:action'), ({ request, params }) => {
        const url = new URL(request.url);
        actions.push(url.pathname);
        const nextSuspended = params.action === 'suspend';
        users = users.map((u) => (u.id === params.userId ? { ...u, suspended: nextSuspended } : u));
        return HttpResponse.json(users.find((u) => u.id === params.userId));
      }),
    );
    const user = userEvent.setup();
    renderApp('/admin/users?email=example.com', adminUser);

    expect(await screen.findByRole('row', { name: /ada@example\.com/ })).toBeInTheDocument();
    expect(requests[0]!.searchParams.get('email')).toBe('example.com');
    expect(requests[0]!.searchParams.get('limit')).toBe('20');
    expect(requests[0]!.searchParams.get('offset')).toBe('0');

    // Self row cannot be suspended.
    const selfRow = screen.getByRole('row', { name: /admin@example\.com/ });
    expect(within(selfRow).getByRole('button', { name: 'Suspend' })).toBeDisabled();

    const adaRow = screen.getByRole('row', { name: /ada@example\.com/ });
    await user.click(within(adaRow).getByRole('button', { name: 'Suspend' }));
    const suspendDialog = await screen.findByRole('dialog');
    await user.click(within(suspendDialog).getByRole('button', { name: 'Suspend User' }));
    await waitFor(() => expect(actions).toContain(`/v1/admin/users/${ids.user}/suspend`));
    expect(await screen.findByText('User suspended')).toBeInTheDocument();

    // Grace starts suspended; unsuspend via the dialog.
    const graceRow = screen.getByRole('row', { name: /grace@example\.com/ });
    expect(within(graceRow).getByText('Suspended')).toBeInTheDocument();
    await user.click(within(graceRow).getByRole('button', { name: 'Unsuspend' }));
    const unsuspendDialog = await screen.findByRole('dialog');
    await user.click(within(unsuspendDialog).getByRole('button', { name: 'Unsuspend User' }));
    await waitFor(() => expect(actions).toContain(`/v1/admin/users/${ids.otherUser}/unsuspend`));
    expect(await screen.findByText('User unsuspended')).toBeInTheDocument();

    // Status filter and search rewrite the query. Ada is now suspended; Grace is active.
    await user.selectOptions(screen.getByLabelText('Status'), 'true');
    await waitFor(() => expect(requests[requests.length - 1]!.searchParams.get('suspended')).toBe('true'));
    await waitFor(() => expect(screen.queryByRole('row', { name: /grace@example\.com/ })).not.toBeInTheDocument());
    expect(screen.getByRole('row', { name: /ada@example\.com/ })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Status'), '');
    await waitFor(() => expect(requests[requests.length - 1]!.searchParams.get('suspended')).toBeNull());

    const search = screen.getByLabelText('Search by email');
    await user.clear(search);
    await user.type(search, 'grace');
    await user.click(screen.getByRole('button', { name: /Search/ }));
    await waitFor(() => expect(requests[requests.length - 1]!.searchParams.get('email')).toBe('grace'));
    expect(requests[requests.length - 1]!.searchParams.has('page')).toBe(false);
    expect(await screen.findByRole('row', { name: /grace@example\.com/ })).toBeInTheDocument();
    expect(screen.queryByRole('row', { name: /ada@example\.com/ })).not.toBeInTheDocument();
  });
});
