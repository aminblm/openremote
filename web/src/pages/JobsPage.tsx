import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Filter, Rss, Search, X } from 'lucide-react';
import { api, errorMessage } from '../api/client';
import type { JobList } from '../api/types';
import { useAuth } from '../auth';
import { JobCard } from '../components/JobCard';
import { useSavedJobs } from '../lib/useSavedJobs';
import { Alert, Button, Field, Input, PageHeader, PaginationBar, Select, Spinner, useToast } from '../components/ui';

const PAGE_SIZE = 20;

interface FilterState {
  q: string;
  remote_type: string;
  employment_type: string;
  tags: string;
  min_salary: string;
  location_restriction: string;
  sort: string;
}

function readFilters(params: URLSearchParams): FilterState {
  return {
    q: params.get('q') ?? '',
    remote_type: params.get('remote_type') ?? '',
    employment_type: params.get('employment_type') ?? '',
    tags: params.getAll('tags').join(','),
    min_salary: params.get('min_salary') ?? '',
    location_restriction: params.get('location_restriction') ?? '',
    sort: params.get('sort') ?? 'newest',
  };
}

export function buildJobsApiQuery(params: URLSearchParams, limit = PAGE_SIZE): URLSearchParams {
  const qs = new URLSearchParams();
  for (const key of ['q', 'remote_type', 'employment_type', 'min_salary', 'location_restriction', 'sort']) {
    const value = params.get(key);
    if (value) qs.set(key, value);
  }
  const tags = params
    .getAll('tags')
    .flatMap((v) => v.split(','))
    .map((v) => v.trim())
    .filter(Boolean);
  if (tags.length > 0) qs.set('tags', tags.join(','));
  const pageRaw = Number(params.get('page') ?? '1');
  const page = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  if (page > 1) qs.set('offset', String((page - 1) * limit));
  qs.set('limit', String(limit));
  return qs;
}

export function feedUrl(params: URLSearchParams): string {
  const qs = new URLSearchParams();
  for (const key of ['q', 'remote_type', 'employment_type', 'min_salary', 'location_restriction', 'sort']) {
    const value = params.get(key);
    if (value) qs.set(key, value);
  }
  const tags = params
    .getAll('tags')
    .flatMap((v) => v.split(','))
    .map((v) => v.trim())
    .filter(Boolean);
  if (tags.length > 0) qs.set('tags', tags.join(','));
  qs.set('limit', '50');
  return `/v1/jobs/feed?${qs.toString()}`;
}

export function JobsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { savedIds, toggle } = useSavedJobs();
  const { notify } = useToast();
  const [draft, setDraft] = useState<FilterState>(() => readFilters(searchParams));
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    setDraft(readFilters(searchParams));
  }, [searchParams]);

  const filters = readFilters(searchParams);
  const apiQuery = buildJobsApiQuery(searchParams);
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);

  const jobsQuery = useQuery({
    queryKey: ['jobs', apiQuery.toString()],
    queryFn: () => api<JobList>(`/v1/jobs?${apiQuery.toString()}`),
  });

  const applyFilters = (event?: FormEvent) => {
    event?.preventDefault();
    const next = new URLSearchParams();
    const fields: Array<[string, string]> = [
      ['q', draft.q.trim()],
      ['remote_type', draft.remote_type],
      ['employment_type', draft.employment_type],
      ['tags', draft.tags.trim()],
      ['min_salary', draft.min_salary.trim()],
      ['location_restriction', draft.location_restriction.trim()],
    ];
    for (const [key, value] of fields) if (value) next.set(key, value);
    if (draft.sort && draft.sort !== 'newest') next.set('sort', draft.sort);
    setSearchParams(next);
    setDrawerOpen(false);
  };

  const clearFilters = () => {
    setDraft({
      q: '',
      remote_type: '',
      employment_type: '',
      tags: '',
      min_salary: '',
      location_restriction: '',
      sort: 'newest',
    });
    setSearchParams(new URLSearchParams());
    setDrawerOpen(false);
  };

  const handleToggleSave = async (jobId: string) => {
    if (!user) {
      navigate('/login', { state: { returnTo: `/?${searchParams.toString()}` } });
      return;
    }
    try {
      await toggle(jobId);
    } catch (error) {
      notify(errorMessage(error), 'error');
    }
  };

  const filterFields = (
    <form onSubmit={applyFilters} className="space-y-4" aria-label="Job filters">
      <Field label="Keywords" htmlFor="filter-q">
        <Input
          id="filter-q"
          value={draft.q}
          placeholder="e.g. TypeScript, designer"
          onChange={(e) => setDraft({ ...draft, q: e.target.value })}
        />
      </Field>
      <Field label="Remote type" htmlFor="filter-remote">
        <Select
          id="filter-remote"
          value={draft.remote_type}
          onChange={(e) => setDraft({ ...draft, remote_type: e.target.value })}
        >
          <option value="">Any</option>
          <option value="fully_remote">Fully remote</option>
          <option value="hybrid">Hybrid</option>
        </Select>
      </Field>
      <Field label="Employment type" htmlFor="filter-employment">
        <Select
          id="filter-employment"
          value={draft.employment_type}
          onChange={(e) => setDraft({ ...draft, employment_type: e.target.value })}
        >
          <option value="">Any</option>
          <option value="full_time">Full-time</option>
          <option value="part_time">Part-time</option>
          <option value="contract">Contract</option>
        </Select>
      </Field>
      <Field label="Tags" htmlFor="filter-tags" hint="Comma-separated; Jobs must match all tags">
        <Input
          id="filter-tags"
          value={draft.tags}
          placeholder="typescript, postgresql"
          onChange={(e) => setDraft({ ...draft, tags: e.target.value })}
        />
      </Field>
      <Field label="Minimum salary" htmlFor="filter-salary">
        <Input
          id="filter-salary"
          type="number"
          min={0}
          value={draft.min_salary}
          onChange={(e) => setDraft({ ...draft, min_salary: e.target.value })}
        />
      </Field>
      <Field label="Location restriction" htmlFor="filter-location">
        <Input
          id="filter-location"
          value={draft.location_restriction}
          placeholder="e.g. EU only"
          onChange={(e) => setDraft({ ...draft, location_restriction: e.target.value })}
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" className="flex-1">
          Apply filters
        </Button>
        <Button type="button" variant="secondary" onClick={clearFilters}>
          Clear
        </Button>
      </div>
    </form>
  );

  return (
    <div>
      <PageHeader
        title="Remote jobs"
        description="Find remote-eligible roles from companies hiring remotely."
      />
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <aside className="hidden lg:block">
          <div className="card sticky top-24 p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Filters</h2>
            {filterFields}
          </div>
        </aside>

        <section>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button variant="secondary" className="lg:hidden" onClick={() => setDrawerOpen(true)}>
              <Filter className="h-4 w-4" aria-hidden="true" />
              Filters
            </Button>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <label htmlFor="sort" className="text-sm font-medium text-slate-700">
                Sort
              </label>
              <Select
                id="sort"
                className="w-auto"
                value={filters.sort}
                onChange={(e) => {
                  const next = new URLSearchParams(searchParams);
                  if (e.target.value === 'newest') next.delete('sort');
                  else next.set('sort', e.target.value);
                  next.delete('page');
                  setSearchParams(next);
                }}
              >
                <option value="newest">Newest</option>
                {filters.q.trim() && <option value="relevance">Relevance</option>}
              </Select>
              <a
                href={feedUrl(searchParams)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 no-underline hover:bg-slate-50"
              >
                <Rss className="h-3.5 w-3.5" aria-hidden="true" />
                RSS
              </a>
            </div>
          </div>

          {jobsQuery.isLoading && <Spinner label="Loading jobs" />}
          {jobsQuery.isError && <Alert>{errorMessage(jobsQuery.error)}</Alert>}
          {jobsQuery.data && (
            <>
              <p className="mb-3 text-sm text-slate-600" data-testid="job-count">
                {jobsQuery.data.pagination.total} {jobsQuery.data.pagination.total === 1 ? 'job' : 'jobs'}
                {filters.q ? ` matching “${filters.q}”` : ''}
              </p>
              {jobsQuery.data.data.length === 0 ? (
                <div className="card p-10 text-center">
                  <Search className="mx-auto mb-2 h-6 w-6 text-slate-400" aria-hidden="true" />
                  <h2 className="font-semibold text-slate-800">No jobs found</h2>
                  <p className="mt-1 text-sm text-slate-600">Try broadening your search or clearing filters.</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {jobsQuery.data.data.map((job) => (
                    <JobCard
                      key={job.id}
                      job={job}
                      saved={savedIds.has(job.id)}
                      onToggleSave={() => void handleToggleSave(job.id)}
                    />
                  ))}
                </div>
              )}
              <PaginationBar
                total={jobsQuery.data.pagination.total}
                limit={jobsQuery.data.pagination.limit}
                offset={jobsQuery.data.pagination.offset}
                onPage={(offset) => {
                  const next = new URLSearchParams(searchParams);
                  const nextPage = offset / PAGE_SIZE + 1;
                  if (nextPage <= 1) next.delete('page');
                  else next.set('page', String(nextPage));
                  setSearchParams(next);
                }}
              />
              {page > 1 && jobsQuery.data.data.length === 0 && (
                <p className="mt-2 text-center text-sm text-slate-500">No jobs on this page.</p>
              )}
            </>
          )}
        </section>
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Job filters"
            className="absolute inset-y-0 right-0 w-full max-w-sm overflow-y-auto bg-white p-5 shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold">Filters</h2>
              <button
                type="button"
                aria-label="Close filters"
                onClick={() => setDrawerOpen(false)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {filterFields}
          </div>
        </div>
      )}
    </div>
  );
}
