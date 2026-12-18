import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { api } from './handlers';
import { server } from './server';
import { baseUser, directoryEntry, ids, makeApplication, makeJob, report } from './fixtures';
import { renderAnonymous, renderApp } from './utils';

describe('public discovery', () => {
  it('renders jobs from URL filters and builds API/RSS URLs correctly', async () => {
    const requested: URL[] = [];
    server.use(
      http.get(api('/v1/jobs'), ({ request }) => {
        const url = new URL(request.url);
        requested.push(url);
        const offset = Number(url.searchParams.get('offset') ?? '0');
        return HttpResponse.json({
          data: [makeJob()],
          pagination: { total: 45, limit: 20, offset },
        });
      }),
    );

    const user = userEvent.setup();
    renderAnonymous('/?q=designer&tags=react&page=2');

    expect(await screen.findByRole('heading', { name: 'Senior TypeScript Engineer' })).toBeInTheDocument();
    expect(requested).toHaveLength(1);
    expect(requested[0]!.searchParams.get('q')).toBe('designer');
    expect(requested[0]!.searchParams.get('tags')).toBe('react');
    expect(requested[0]!.searchParams.get('offset')).toBe('20');
    expect(requested[0]!.searchParams.get('limit')).toBe('20');

    const rss = screen.getByRole('link', { name: 'RSS' });
    expect(rss).toHaveAttribute('href', '/v1/jobs/feed?q=designer&tags=react&limit=50');
    expect(rss.getAttribute('href')).not.toMatch(/page|offset/);

    // Relevance is only offered when a keyword is present, and changes the API sort.
    const sort = screen.getByLabelText('Sort');
    expect(within(sort).getByRole('option', { name: 'Relevance' })).toBeInTheDocument();
    await user.selectOptions(sort, 'relevance');
    await waitFor(() => {
      const last = requested[requested.length - 1]!;
      expect(last.searchParams.get('sort')).toBe('relevance');
      expect(last.searchParams.get('offset')).toBeNull();
    });

    // Submitting the filter form rewrites the URL/query.
    const keywords = screen.getByLabelText('Keywords');
    await user.clear(keywords);
    await user.type(keywords, 'backend');
    await user.clear(screen.getByLabelText('Tags'));
    await user.type(screen.getByLabelText('Tags'), 'TypeScript, Node');
    await user.selectOptions(screen.getByLabelText('Remote type'), 'hybrid');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => {
      const last = requested[requested.length - 1]!;
      expect(last.searchParams.get('q')).toBe('backend');
      expect(last.searchParams.get('tags')).toBe('TypeScript,Node');
      expect(last.searchParams.get('remote_type')).toBe('hybrid');
    });
    expect(screen.getByText(/45 jobs/)).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toHaveTextContent('Page 1 of 3');
  });

  it('shows an empty state when there are no matching jobs', async () => {
    server.use(
      http.get(api('/v1/jobs'), () =>
        HttpResponse.json({ data: [], pagination: { total: 0, limit: 20, offset: 0 } }),
      ),
    );
    renderAnonymous('/');
    expect(await screen.findByRole('heading', { name: 'No jobs found' })).toBeInTheDocument();
  });

  it('renders the company directory and links to a company page', async () => {
    const requested: URL[] = [];
    server.use(
      http.get(api('/v1/companies'), ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json({ data: [directoryEntry], pagination: { total: 1, limit: 20, offset: 0 } });
      }),
    );
    const user = userEvent.setup();
    renderAnonymous('/companies');

    expect(await screen.findByRole('link', { name: 'Acme Remote' })).toHaveAttribute(
      'href',
      `/companies/${ids.company}`,
    );
    expect(screen.getByText('acme.example.com')).toBeInTheDocument();
    expect(screen.getByText('3 live jobs')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Search companies'), 'acme');
    await user.click(screen.getByRole('button', { name: /Search/ }));
    await waitFor(() => {
      const last = requested[requested.length - 1]!;
      expect(last.searchParams.get('q')).toBe('acme');
      expect(last.searchParams.get('sort')).toBe('jobs');
    });

    await user.selectOptions(screen.getByLabelText('Sort by'), 'name');
    await waitFor(() => {
      const last = requested[requested.length - 1]!;
      expect(last.searchParams.get('sort')).toBe('name');
    });
  });

  it('renders a public company page with its live jobs', async () => {
    renderAnonymous(`/companies/${ids.company}`);
    expect(await screen.findByRole('heading', { name: 'Acme Remote' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /acme\.example\.com/ })).toHaveAttribute(
      'href',
      'https://acme.example.com',
    );
    expect(await screen.findByRole('heading', { name: 'Senior TypeScript Engineer' })).toBeInTheDocument();
  });
});

describe('job detail', () => {
  it('records a single view beacon and an apply-click beacon for external targets', async () => {
    const beacons: string[] = [];
    server.use(
      http.get(api('/v1/jobs/:jobId'), () =>
        HttpResponse.json(
          makeJob({
            accepts_applications: true,
            apply_url: 'https://acme.example.com/apply',
            apply_email: 'jobs@acme.example.com',
          }),
        ),
      ),
      http.post(api('/v1/jobs/:jobId/view'), ({ request }) => {
        beacons.push(`${request.method} ${new URL(request.url).pathname}`);
        return new HttpResponse(null, { status: 204 });
      }),
      http.post(api('/v1/jobs/:jobId/apply-click'), ({ request }) => {
        beacons.push(`${request.method} ${new URL(request.url).pathname}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderAnonymous(`/jobs/${ids.job}`);

    expect(await screen.findByRole('heading', { name: 'Senior TypeScript Engineer' })).toBeInTheDocument();
    expect(screen.getByText(/USD.*120.*160.*\/yr/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Apply now' })).toHaveAttribute('href', `/jobs/${ids.job}/apply`);

    await waitFor(() => {
      expect(beacons.filter((b) => b.endsWith('/view'))).toHaveLength(1);
    });

    const external = screen.getByRole('link', { name: 'Apply on company site' });
    expect(external).toHaveAttribute('href', 'https://acme.example.com/apply');
    external.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(external);

    await waitFor(() => {
      expect(beacons).toContain('POST /v1/jobs/cccccccc-cccc-4ccc-8ccc-cccccccccccc/apply-click');
    });
    // An email link is also tracked; the in-app Apply link is not.
    const email = screen.getByRole('link', { name: 'Apply by email' });
    email.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(email);
    await waitFor(() => {
      expect(beacons.filter((b) => b.endsWith('/apply-click'))).toHaveLength(2);
    });
    expect(beacons.filter((b) => b.endsWith('/view'))).toHaveLength(1);
  });

  it('shows an existing application status instead of the Apply button', async () => {
    server.use(
      http.get(api('/v1/jobs/:jobId'), () =>
        HttpResponse.json(makeJob({ accepts_applications: true, apply_url: null })),
      ),
      http.get(api('/v1/me/applications'), () => HttpResponse.json({ data: [makeApplication()] })),
    );
    renderApp(`/jobs/${ids.job}`, baseUser);
    expect(await screen.findByRole('heading', { name: 'Senior TypeScript Engineer' })).toBeInTheDocument();
    expect(await screen.findByText(/You applied on/i)).toBeInTheDocument();
    expect(screen.getByText('Submitted')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Apply now' })).not.toBeInTheDocument();
  });

  it('reports a job, showing a duplicate conflict inline', async () => {
    server.use(
      http.post(api('/v1/jobs/:jobId/reports'), () =>
        HttpResponse.json(
          { title: 'Conflict', status: 409, detail: 'You have already reported this job' },
          { status: 409 },
        ),
      ),
    );

    const user = userEvent.setup();
    renderApp(`/jobs/${ids.job}`, baseUser);
    await screen.findByRole('heading', { name: 'Senior TypeScript Engineer' });
    await user.click(await screen.findByRole('button', { name: /Report/ }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Reason'), 'fraud');
    await user.type(screen.getByLabelText(/Comment/), 'Looks suspicious');
    await user.click(screen.getByRole('button', { name: 'Submit report' }));
    expect(await screen.findByText('You have already reported this job')).toBeInTheDocument();
    // Dialog remains open for correction/resubmission.
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    server.use(
      http.post(api('/v1/jobs/:jobId/reports'), () => HttpResponse.json(report, { status: 201 })),
    );
    await user.click(screen.getByRole('button', { name: 'Submit report' }));
    expect(await screen.findByText(/your report has been submitted/i)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
