import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { api } from './handlers';
import { server } from './server';
import { analytics, baseUser, ids, makeApplication, makeJob } from './fixtures';
import { renderApp } from './utils';

describe('console applicants', () => {
  it('lists applicants with a status filter and links to the application detail', async () => {
    const requested: URL[] = [];
    const submitted = makeApplication();
    server.use(
      http.get(api('/v1/jobs/:jobId/applications'), ({ request }) => {
        const url = new URL(request.url);
        requested.push(url);
        const status = url.searchParams.get('status');
        return HttpResponse.json({
          data: status === 'hired' ? [] : [submitted],
        });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/console/${ids.company}/jobs/${ids.job}/applications`, baseUser);

    expect(await screen.findByRole('heading', { name: /Applicants — Senior TypeScript Engineer/ })).toBeInTheDocument();
    const row = screen.getByText('Ada Lovelace').closest('li')!;
    expect(within(row).getByText('ada@example.com')).toBeInTheDocument();
    expect(within(row).getByText('Submitted')).toBeInTheDocument();
    expect(requested[0]!.searchParams.get('status')).toBe('all');
    expect(
      within(row).getByRole('link', { name: 'View application' }),
    ).toHaveAttribute('href', `/console/${ids.company}/jobs/${ids.job}/applications/${ids.application}`);

    await user.click(screen.getByRole('button', { name: 'Hired' }));
    await waitFor(() => {
      const last = requested[requested.length - 1]!;
      expect(last.searchParams.get('status')).toBe('hired');
    });
    expect(await screen.findByText('No applications in this view.')).toBeInTheDocument();
  });

  it('shows the application profile snapshot and marks an applicant as hired', async () => {
    let application = makeApplication();
    const patches: unknown[] = [];
    server.use(
      http.get(api('/v1/applications/:applicationId'), () => HttpResponse.json(application)),
      http.patch(api('/v1/applications/:applicationId'), async ({ request }) => {
        const body = (await request.json()) as { status: 'hired' | 'rejected' };
        patches.push(body);
        application = { ...application, status: body.status };
        return HttpResponse.json(application);
      }),
    );
    const user = userEvent.setup();
    renderApp(
      `/console/${ids.company}/jobs/${ids.job}/applications/${ids.application}`,
      baseUser,
    );

    expect(await screen.findByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument();
    expect(screen.getByText('I would love to work on this.')).toBeInTheDocument();
    expect(screen.getByText('I like databases and clean APIs.')).toBeInTheDocument();
    expect(screen.getByText('PostgreSQL')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /GitHub/ })).toHaveAttribute('href', 'https://github.com/ada');
    expect(screen.getByRole('link', { name: 'View Job' })).toHaveAttribute('href', `/jobs/${ids.job}`);

    await user.click(screen.getByRole('button', { name: 'Mark as hired' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/The decision is final/);
    await user.click(within(dialog).getByRole('button', { name: 'Mark as hired' }));

    expect(await screen.findByText('Hired')).toBeInTheDocument();
    expect(patches).toEqual([{ status: 'hired' }]);
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    expect(screen.getByText(/can no longer be changed/)).toBeInTheDocument();
  });

  it('rejects a submitted application and locks terminal decisions', async () => {
    let application = makeApplication();
    const patches: unknown[] = [];
    server.use(
      http.get(api('/v1/applications/:applicationId'), () => HttpResponse.json(application)),
      http.patch(api('/v1/applications/:applicationId'), async ({ request }) => {
        const body = (await request.json()) as { status: 'hired' | 'rejected' };
        patches.push(body);
        application = { ...application, status: body.status };
        return HttpResponse.json(application);
      }),
    );
    const user = userEvent.setup();
    renderApp(
      `/console/${ids.company}/jobs/${ids.job}/applications/${ids.application}`,
      baseUser,
    );
    expect(await screen.findByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Reject application' }));

    expect(await screen.findByText('Rejected')).toBeInTheDocument();
    expect(patches).toEqual([{ status: 'rejected' }]);
    expect(screen.queryByRole('button', { name: 'Mark as hired' })).not.toBeInTheDocument();
  });

  it('shows an error when the application is not accessible', async () => {
    server.use(
      http.get(api('/v1/applications/:applicationId'), () =>
        HttpResponse.json({ title: 'Not Found', status: 404, detail: 'Application not found' }, { status: 404 }),
      ),
    );
    renderApp(
      `/console/${ids.company}/jobs/${ids.job}/applications/${ids.application}`,
      baseUser,
    );
    expect(await screen.findByText('Application not found')).toBeInTheDocument();
  });
});

describe('company analytics', () => {
  it('renders totals, an SVG chart with a metric toggle, a per-Job table and the aggregate note', async () => {
    const requested: string[] = [];
    server.use(
      http.get(api('/v1/companies/:companyId/analytics'), ({ request }) => {
        const url = new URL(request.url);
        requested.push(url.searchParams.get('days') ?? '');
        const days = Number(url.searchParams.get('days') ?? '30');
        return HttpResponse.json({ ...analytics, days });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/console/${ids.company}/analytics?days=7`, baseUser);

    expect(await screen.findByTestId('metric-views')).toHaveTextContent('120');
    expect(screen.getByTestId('metric-apply-clicks')).toHaveTextContent('15');
    expect(screen.getByTestId('metric-applications')).toHaveTextContent('3');
    expect(screen.getByTestId('metric-saves')).toHaveTextContent('7');
    expect(requested).toEqual(['7']);

    const chart = screen.getByTestId('analytics-chart');
    expect(chart.tagName.toLowerCase()).toBe('svg');
    expect(screen.getByRole('img', { name: 'Views over time' })).toBe(chart);
    expect(chart.querySelectorAll('rect')).toHaveLength(analytics.series.length);

    await user.click(screen.getByRole('button', { name: 'Apply clicks' }));
    expect(screen.getByRole('img', { name: 'Apply clicks over time' })).toBe(chart);
    expect(screen.getByRole('button', { name: 'Apply clicks' })).toHaveAttribute('aria-pressed', 'true');

    const table = screen.getByRole('table', { name: 'Per-Job performance' });
    expect(within(table).getByText('Senior TypeScript Engineer')).toBeInTheDocument();
    expect(within(table).getByText('Product Designer')).toBeInTheDocument();
    expect(within(table).getByText('Closed')).toBeInTheDocument();

    expect(screen.getByText('First-party, aggregate-only analytics.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Last 90 days' }));
    await waitFor(() => expect(requested[requested.length - 1]).toBe('90'));
    expect(requested).toEqual(['7', '90']);
  });

  it('shows an empty table state when the company has no Jobs', async () => {
    server.use(
      http.get(api('/v1/companies/:companyId/analytics'), () =>
        HttpResponse.json({
          days: 30,
          totals: { views: 0, apply_clicks: 0, applications: 0, saves: 0 },
          series: [{ date: '2026-12-18', views: 0, apply_clicks: 0, applications: 0 }],
          jobs: [],
        }),
      ),
    );
    renderApp(`/console/${ids.company}/analytics`, baseUser);
    expect(await screen.findByText('No Jobs yet.')).toBeInTheDocument();
    // Jobs are fetched by the console layout too; the default public job mock is unrelated here.
    expect(makeJob()).toBeDefined();
  });
});
