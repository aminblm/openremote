import { describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { api } from './handlers';
import { server } from './server';
import { baseUser, directoryEntry, ids, makeApplication, makeJob, report } from './fixtures';
import { renderAnonymous, renderApp } from './utils';

function last<T>(items: T[]): T {
  return items[items.length - 1]!;
}

describe('public discovery', () => {
  it('renders jobs from URL filters and builds API/RSS URLs correctly', async () => {
    const requested: URL[] = [];
    server.use(
      http.get(api('/v1/jobs'), ({ request }) => {
        const url = new URL(request.url);
        requested.push(url);
        const offset = Number(url.searchParams.get('offset') ?? '0');
        return HttpResponse.json({
          data: [
            makeJob({ id: offset === 0 ? ids.job : 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' }),
          ],
          pagination: { total: 45, limit: 20, offset },
        });
      }),
    );

    const user = userEvent.setup();
    renderAnonymous('/?q=designer&tags=react&page=2');

    expect(
      await screen.findByRole('button', { name: 'Senior TypeScript Engineer at Acme Remote' }),
    ).toBeInTheDocument();
    // A shared ?page=2 link restores the feed by loading forward from page 1.
    await waitFor(() =>
      expect(requested.some((url) => url.searchParams.get('offset') === '20')).toBe(true),
    );
    expect(requested[0]!.searchParams.get('q')).toBe('designer');
    expect(requested[0]!.searchParams.get('tags')).toBe('react');
    expect(requested[0]!.searchParams.get('offset')).toBeNull();
    expect(requested[0]!.searchParams.get('limit')).toBe('20');

    const rss = screen.getByRole('link', { name: 'RSS' });
    expect(rss).toHaveAttribute('href', '/v1/jobs/feed?q=designer&tags=react&limit=50');
    expect(rss.getAttribute('href')).not.toMatch(/page|offset/);

    // Relevance is only offered when a keyword is present, and changes the API sort.
    const sort = screen.getByLabelText('Sort');
    expect(within(sort).getByRole('option', { name: 'Relevance' })).toBeInTheDocument();
    await user.selectOptions(sort, 'relevance');
    await waitFor(() => {
      const latest = last(requested);
      expect(latest.searchParams.get('sort')).toBe('relevance');
      expect(latest.searchParams.get('offset')).toBeNull();
    });

    // Submitting the advanced filter form rewrites the URL/query.
    const keywords = screen.getByLabelText('Keywords');
    await user.clear(keywords);
    await user.type(keywords, 'backend');
    await user.clear(screen.getByLabelText('Tags'));
    await user.type(screen.getByLabelText('Tags'), 'TypeScript, Node');
    await user.selectOptions(screen.getByLabelText('Remote type'), 'hybrid');
    await waitFor(() => {
      const latest = last(requested);
      expect(latest.searchParams.get('q')).toBe('backend');
      expect(latest.searchParams.get('tags')).toBe('TypeScript,Node');
      expect(latest.searchParams.get('remote_type')).toBe('hybrid');
    });
    expect(screen.getByText(/45 jobs/)).toBeInTheDocument();
  });

  it('renders compact job cards without descriptions', async () => {
    renderAnonymous('/');

    expect(
      await screen.findByRole('button', { name: 'Senior TypeScript Engineer at Acme Remote' }),
    ).toBeInTheDocument();
    const card = screen.getAllByTestId('job-row')[0]!;
    expect(within(card).getByText('Acme Remote')).toBeInTheDocument();
    expect(within(card).getByText('Fully remote')).toBeInTheDocument();
    expect(within(card).getByText(/120k.*160k.*USD/)).toBeInTheDocument();
    expect(within(card).getAllByText('typescript').length).toBeGreaterThan(0);
    expect(within(card).getAllByText('postgresql').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Build a great remote job board/)).not.toBeInTheDocument();
  });

  it('shows removable chips for active filters and updates the query', async () => {
    const requested: URL[] = [];
    server.use(
      http.get(api('/v1/jobs'), ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json({ data: [makeJob()], pagination: { total: 1, limit: 20, offset: 0 } });
      }),
    );
    const user = userEvent.setup();
    renderAnonymous('/?q=designer&remote_type=hybrid&tags=react,node');

    expect(await screen.findByText('Search: designer')).toBeInTheDocument();
    expect(screen.getByText('Remote: Hybrid')).toBeInTheDocument();
    expect(screen.getByText('Tag: react')).toBeInTheDocument();
    expect(screen.getByText('Tag: node')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove filter Tag: react' }));
    await waitFor(() => {
      expect(screen.queryByText('Tag: react')).not.toBeInTheDocument();
      expect(last(requested).searchParams.get('tags')).toBe('node');
    });

    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    await waitFor(() => {
      expect(screen.queryByText('Search: designer')).not.toBeInTheDocument();
      expect(last(requested).searchParams.get('q')).toBeNull();
    });
  });

  it('debounces keyword typing into a live query', async () => {
    const requested: URL[] = [];
    server.use(
      http.get(api('/v1/jobs'), ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json({ data: [makeJob()], pagination: { total: 1, limit: 20, offset: 0 } });
      }),
    );
    const user = userEvent.setup();
    renderAnonymous('/');
    await screen.findByRole('button', { name: 'Senior TypeScript Engineer at Acme Remote' });

    await user.type(screen.getByLabelText('Keywords'), 'rust');
    await waitFor(
      () => {
        expect(last(requested).searchParams.get('q')).toBe('rust');
      },
      { timeout: 2000 },
    );
  });

  it('shows every filter inline with a single search bar', async () => {
    renderAnonymous('/');
    await screen.findByRole('button', { name: 'Senior TypeScript Engineer at Acme Remote' });

    expect(screen.getAllByLabelText('Keywords')).toHaveLength(1);
    expect(screen.getByLabelText('Remote type')).toBeInTheDocument();
    expect(screen.getByLabelText('Employment type')).toBeInTheDocument();
    expect(screen.getByLabelText('Tags')).toBeInTheDocument();
    expect(screen.getByLabelText('Minimum salary')).toBeInTheDocument();
    expect(screen.getByLabelText('Location restriction')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /More filters/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Filters/ })).not.toBeInTheDocument();
  });

  it('expands a job row inline and records one view', async () => {
    const views: string[] = [];
    server.use(
      http.post(api('/v1/jobs/:jobId/view'), ({ request }) => {
        views.push(new URL(request.url).pathname);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderAnonymous('/');

    const header = await screen.findByRole('button', {
      name: 'Senior TypeScript Engineer at Acme Remote',
    });
    expect(header).toHaveAttribute('aria-expanded', 'false');
    await user.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/Build a great remote job board/)).toBeInTheDocument();
    await waitFor(() => expect(views).toHaveLength(1));

    await user.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(/Build a great remote job board/)).not.toBeInTheDocument();
    expect(views).toHaveLength(1);
  });

  it('appends the next page when Load more is clicked', async () => {
    const secondId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const requested: URL[] = [];
    server.use(
      http.get(api('/v1/jobs'), ({ request }) => {
        const url = new URL(request.url);
        requested.push(url);
        const offset = Number(url.searchParams.get('offset') ?? '0');
        const data =
          offset === 0
            ? [makeJob()]
            : [makeJob({ id: secondId, title: 'Second Page Engineer' })];
        return HttpResponse.json({ data, pagination: { total: 21, limit: 20, offset } });
      }),
    );
    const user = userEvent.setup();
    renderAnonymous('/');

    expect(
      await screen.findByRole('button', { name: 'Senior TypeScript Engineer at Acme Remote' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Showing 1 of 21 jobs')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(
      await screen.findByRole('button', { name: 'Second Page Engineer at Acme Remote' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Showing 2 of 21 jobs')).toBeInTheDocument();
    expect(screen.getByText("You've reached the end.")).toBeInTheDocument();
    expect(requested.some((url) => url.searchParams.get('offset') === '20')).toBe(true);
  });

  it('applies a tag filter when a tag pill is clicked', async () => {
    const requested: URL[] = [];
    server.use(
      http.get(api('/v1/jobs'), ({ request }) => {
        requested.push(new URL(request.url));
        return HttpResponse.json({ data: [makeJob()], pagination: { total: 1, limit: 20, offset: 0 } });
      }),
    );
    const user = userEvent.setup();
    renderAnonymous('/');

    await screen.findByRole('button', { name: 'Senior TypeScript Engineer at Acme Remote' });
    await user.click(screen.getAllByRole('button', { name: 'typescript' })[0]!);
    await waitFor(() => expect(last(requested).searchParams.get('tags')).toBe('typescript'));
    expect(await screen.findByText('Tag: typescript')).toBeInTheDocument();
  });

  it('links Apply to the external target', async () => {
    renderAnonymous('/');
    await screen.findByRole('button', { name: 'Senior TypeScript Engineer at Acme Remote' });
    const apply = screen.getByRole('link', { name: 'Apply' });
    expect(apply).toHaveAttribute('href', 'https://acme.example.com/apply');
    expect(apply).toHaveAttribute('target', '_blank');
  });

  it('links Apply to an email target', async () => {
    server.use(
      http.get(api('/v1/jobs'), () =>
        HttpResponse.json({
          data: [makeJob({ apply_url: null, apply_email: 'jobs@acme.example.com' })],
          pagination: { total: 1, limit: 20, offset: 0 },
        }),
      ),
    );
    renderAnonymous('/');
    await screen.findByRole('button', { name: 'Senior TypeScript Engineer at Acme Remote' });
    expect(screen.getByRole('link', { name: 'Apply' })).toHaveAttribute(
      'href',
      'mailto:jobs@acme.example.com',
    );
  });

  it('links Apply to the in-app apply page when the Job accepts applications', async () => {
    server.use(
      http.get(api('/v1/jobs'), () =>
        HttpResponse.json({
          data: [makeJob({ apply_url: null, accepts_applications: true })],
          pagination: { total: 1, limit: 20, offset: 0 },
        }),
      ),
    );
    renderAnonymous('/');
    await screen.findByRole('button', { name: 'Senior TypeScript Engineer at Acme Remote' });
    expect(screen.getByRole('link', { name: 'Apply' })).toHaveAttribute(
      'href',
      `/jobs/${ids.job}/apply`,
    );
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
      const latest = last(requested);
      expect(latest.searchParams.get('q')).toBe('acme');
      expect(latest.searchParams.get('sort')).toBe('jobs');
    });

    await user.selectOptions(screen.getByLabelText('Sort by'), 'name');
    await waitFor(() => {
      const latest = last(requested);
      expect(latest.searchParams.get('sort')).toBe('name');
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
  it('sends anonymous apply clicks to sign in without tracking them', async () => {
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
    expect(screen.getByRole('link', { name: 'Apply now' })).toHaveAttribute('href', `/jobs/${ids.job}/apply`);
    expect(screen.getByText('Sign in to apply.')).toBeInTheDocument();

    await waitFor(() => {
      expect(beacons.filter((b) => b.endsWith('/view'))).toHaveLength(1);
    });

    fireEvent.click(screen.getByRole('link', { name: 'Apply on company site' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(beacons.filter((b) => b.endsWith('/apply-click'))).toHaveLength(0);
  });

  it('records apply-click beacons for external targets when signed in', async () => {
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
      http.get(api('/v1/me/applications'), () => HttpResponse.json({ data: [] })),
      http.post(api('/v1/jobs/:jobId/view'), ({ request }) => {
        beacons.push(`${request.method} ${new URL(request.url).pathname}`);
        return new HttpResponse(null, { status: 204 });
      }),
      http.post(api('/v1/jobs/:jobId/apply-click'), ({ request }) => {
        beacons.push(`${request.method} ${new URL(request.url).pathname}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderApp(`/jobs/${ids.job}`, baseUser);

    expect(await screen.findByRole('heading', { name: 'Senior TypeScript Engineer' })).toBeInTheDocument();
    expect(screen.queryByText('Sign in to apply.')).not.toBeInTheDocument();

    const external = screen.getByRole('link', { name: 'Apply on company site' });
    external.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(external);

    await waitFor(() => {
      expect(beacons).toContain('POST /v1/jobs/cccccccc-cccc-4ccc-8ccc-cccccccccccc/apply-click');
    });
    // An email link is also tracked.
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
