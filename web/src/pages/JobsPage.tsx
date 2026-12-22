import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronDown, Filter, Rss, Search, X } from 'lucide-react';
import { api, errorMessage } from '../api/client';
import type { JobList } from '../api/types';
import { useAuth } from '../auth';
import { JobCard } from '../components/JobCard';
import { useSavedJobs } from '../lib/useSavedJobs';
import {
  Alert,
  Button,
  Field,
  FilterChip,
  Input,
  PageHeader,
  PaginationBar,
  Select,
  Skeleton,
  useToast,
} from '../components/ui';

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

const EMPTY_FILTERS: FilterState = {
  q: '',
  remote_type: '',
  employment_type: '',
  tags: '',
  min_salary: '',
  location_restriction: '',
  sort: 'newest',
};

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

function filtersToParams(state: FilterState): URLSearchParams {
  const next = new URLSearchParams();
  const q = state.q.trim();
  const fields: Array<[string, string]> = [
    ['q', q],
    ['remote_type', state.remote_type],
    ['employment_type', state.employment_type],
    ['tags', state.tags.trim()],
    ['min_salary', state.min_salary.trim()],
    ['location_restriction', state.location_restriction.trim()],
  ];
  for (const [key, value] of fields) if (value) next.set(key, value);
  if (q && state.sort === 'relevance') next.set('sort', 'relevance');
  return next;
}

function tagList(value: string): string[] {
  return value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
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
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const lastWritten = useRef<string | null>(null);

  useEffect(() => {
    const key = searchParams.toString();
    if (lastWritten.current === key) return;
    lastWritten.current = key;
    setDraft(readFilters(searchParams));
  }, [searchParams]);

  const filters = readFilters(searchParams);
  const apiQuery = buildJobsApiQuery(searchParams);
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);

  const jobsQuery = useQuery({
    queryKey: ['jobs', apiQuery.toString()],
    queryFn: () => api<JobList>(`/v1/jobs?${apiQuery.toString()}`),
    placeholderData: keepPreviousData,
  });

  const commit = (next: FilterState, replace = false) => {
    const params = filtersToParams(next);
    lastWritten.current = params.toString();
    setDraft(next);
    setSearchParams(params, { replace });
  };

  // Merge in-progress text edits so changing a select never discards typed input.
  const withDraft = (patch: Partial<FilterState>): FilterState => ({
    ...readFilters(searchParams),
    ...draft,
    ...patch,
  });

  // Keyword filtering is live with a short debounce; other controls commit explicitly.
  useEffect(() => {
    const current = searchParams.get('q') ?? '';
    const next = draft.q.trim();
    if (next === current) return;
    const timer = window.setTimeout(() => {
      const params = filtersToParams({ ...readFilters(searchParams), q: next });
      lastWritten.current = params.toString();
      setSearchParams(params, { replace: true });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draft.q, searchParams, setSearchParams]);

  const applyFilters = (event?: FormEvent) => {
    event?.preventDefault();
    commit(draft);
  };

  const applyAdvanced = () => {
    const current = readFilters(searchParams);
    commit({
      ...current,
      q: draft.q,
      tags: draft.tags,
      min_salary: draft.min_salary,
      location_restriction: draft.location_restriction,
    });
  };

  const clearFilters = () => {
    lastWritten.current = '';
    setDraft(EMPTY_FILTERS);
    setSearchParams(new URLSearchParams());
    setAdvancedOpen(false);
  };

  const removeChip = (key: keyof FilterState, value?: string) => {
    const next = readFilters(searchParams);
    if (key === 'tags' && value !== undefined) {
      next.tags = tagList(next.tags)
        .filter((tag) => tag !== value)
        .join(',');
    } else {
      next[key] = '';
    }
    commit(next);
  };

  const chips: Array<{ key: keyof FilterState; value?: string; label: string }> = [];
  if (filters.q) chips.push({ key: 'q', label: `Search: ${filters.q}` });
  if (filters.remote_type) {
    chips.push({
      key: 'remote_type',
      label: `Remote: ${filters.remote_type === 'hybrid' ? 'Hybrid' : 'Fully remote'}`,
    });
  }
  if (filters.employment_type) {
    const label =
      filters.employment_type === 'part_time'
        ? 'Part-time'
        : filters.employment_type === 'contract'
          ? 'Contract'
          : 'Full-time';
    chips.push({ key: 'employment_type', label: `Type: ${label}` });
  }
  for (const tag of tagList(filters.tags)) chips.push({ key: 'tags', value: tag, label: `Tag: ${tag}` });
  if (filters.min_salary) chips.push({ key: 'min_salary', label: `Min salary: ${filters.min_salary}` });
  if (filters.location_restriction) {
    chips.push({ key: 'location_restriction', label: `Location: ${filters.location_restriction}` });
  }

  const activeCount = chips.length;
  const advancedCount =
    tagList(filters.tags).length + (filters.min_salary ? 1 : 0) + (filters.location_restriction ? 1 : 0);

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

  return (
    <div>
      <PageHeader
        title="Remote jobs"
        description="Find remote-eligible roles from companies hiring remotely."
      />

      <form
        onSubmit={applyFilters}
        aria-label="Job filters"
        className="card mb-4 p-3 lg:sticky lg:top-16 lg:z-20"
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <Input
              id="filter-q"
              aria-label="Keywords"
              className="pl-9 pr-9"
              placeholder="Search jobs, companies, tags…"
              value={draft.q}
              onChange={(event) => setDraft({ ...draft, q: event.target.value })}
            />
            {draft.q && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => commit(withDraft({ q: '' }))}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <Button
            type="button"
            variant="secondary"
            className="lg:hidden"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((value) => !value)}
          >
            <Filter className="h-4 w-4" aria-hidden="true" />
            Filters{activeCount > 0 ? ` (${activeCount})` : ''}
          </Button>
        </div>

        <div className={`mt-2 flex flex-wrap items-center gap-2 ${mobileOpen ? '' : 'hidden lg:flex'}`}>
          <Select
            id="filter-remote"
            aria-label="Remote type"
            className="w-auto"
            value={draft.remote_type}
            onChange={(event) => commit(withDraft({ remote_type: event.target.value }))}
          >
            <option value="">Any remote type</option>
            <option value="fully_remote">Fully remote</option>
            <option value="hybrid">Hybrid</option>
          </Select>
          <Select
            id="filter-employment"
            aria-label="Employment type"
            className="w-auto"
            value={draft.employment_type}
            onChange={(event) => commit(withDraft({ employment_type: event.target.value }))}
          >
            <option value="">Any employment type</option>
            <option value="full_time">Full-time</option>
            <option value="part_time">Part-time</option>
            <option value="contract">Contract</option>
          </Select>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((value) => !value)}
          >
            More filters{advancedCount > 0 ? ` (${advancedCount})` : ''}
            <ChevronDown
              className={`h-4 w-4 transition-transform ${advancedOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </Button>
        </div>

        {advancedOpen && (
          <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-[1fr_160px_1fr_auto]">
            <Field label="Tags" htmlFor="filter-tags" hint="Comma-separated; Jobs must match all tags">
              <Input
                id="filter-tags"
                value={draft.tags}
                placeholder="typescript, postgresql"
                onChange={(event) => setDraft({ ...draft, tags: event.target.value })}
                onBlur={applyAdvanced}
              />
            </Field>
            <Field label="Minimum salary" htmlFor="filter-salary">
              <Input
                id="filter-salary"
                type="number"
                min={0}
                value={draft.min_salary}
                onChange={(event) => setDraft({ ...draft, min_salary: event.target.value })}
                onBlur={applyAdvanced}
              />
            </Field>
            <Field label="Location restriction" htmlFor="filter-location">
              <Input
                id="filter-location"
                value={draft.location_restriction}
                placeholder="e.g. EU only"
                onChange={(event) => setDraft({ ...draft, location_restriction: event.target.value })}
                onBlur={applyAdvanced}
              />
            </Field>
            <div className="flex items-end">
              <Button type="submit" className="w-full">
                Apply filters
              </Button>
            </div>
          </div>
        )}

        {chips.length > 0 && (
          <div
            className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3"
            aria-label="Active filters"
          >
            {chips.map((chip) => (
              <FilterChip
                key={`${chip.key}:${chip.value ?? ''}`}
                label={chip.label}
                onRemove={() => removeChip(chip.key, chip.value)}
              />
            ))}
            <button
              type="button"
              onClick={clearFilters}
              className="ml-1 text-xs font-medium text-emerald-700 hover:underline"
            >
              Clear all
            </button>
          </div>
        )}
      </form>

      <section>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <p className="text-sm text-slate-600" data-testid="job-count">
            {jobsQuery.isError
              ? 'Could not load jobs'
              : jobsQuery.data
                ? `${jobsQuery.data.pagination.total} ${
                    jobsQuery.data.pagination.total === 1 ? 'job' : 'jobs'
                  }${filters.q ? ` matching “${filters.q}”` : ''}`
                : 'Loading jobs…'}
          </p>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label htmlFor="sort" className="text-sm font-medium text-slate-700">
              Sort
            </label>
            <Select
              id="sort"
              className="w-auto"
              value={filters.sort}
              onChange={(event) => commit(withDraft({ sort: event.target.value }))}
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

        {jobsQuery.isLoading && (
          <div className="grid gap-3 lg:grid-cols-2" role="status">
            <span className="sr-only">Loading jobs</span>
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="card space-y-2 p-4">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/3" />
                <Skeleton className="h-3 w-1/2" />
                <Skeleton className="h-3 w-1/4" />
              </div>
            ))}
          </div>
        )}

        {jobsQuery.isError && (
          <div className="card p-6">
            <Alert>{errorMessage(jobsQuery.error)}</Alert>
            <div className="mt-3 flex justify-center">
              <Button variant="secondary" onClick={() => void jobsQuery.refetch()}>
                Retry
              </Button>
            </div>
          </div>
        )}

        {jobsQuery.data && (
          <div
            className={jobsQuery.isFetching ? 'opacity-60 transition-opacity' : undefined}
            aria-busy={jobsQuery.isFetching}
          >
            {jobsQuery.data.data.length === 0 ? (
              <div className="card p-10 text-center">
                <Search className="mx-auto mb-2 h-6 w-6 text-slate-400" aria-hidden="true" />
                <h2 className="font-semibold text-slate-800">No jobs found</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Try broadening your search or clearing filters.
                </p>
                {activeCount > 0 && (
                  <Button variant="secondary" className="mt-4" onClick={clearFilters}>
                    Clear filters
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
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
              numbered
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
          </div>
        )}
      </section>
    </div>
  );
}
