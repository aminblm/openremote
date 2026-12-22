import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { ChevronDown, Filter, Rss, Search, X } from 'lucide-react';
import { api, errorMessage } from '../api/client';
import type { EmploymentType, JobList, RemoteType } from '../api/types';
import { useAuth } from '../auth';
import { JobRow } from '../components/JobRow';
import { employmentTypeLabel, remoteTypeLabel } from '../lib/format';
import { useSavedJobs } from '../lib/useSavedJobs';
import {
  Alert,
  Button,
  Field,
  FilterChip,
  Input,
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

const FILTER_KEYS = [
  'q',
  'remote_type',
  'employment_type',
  'min_salary',
  'location_restriction',
  'sort',
] as const;

function readFilters(params: URLSearchParams): FilterState {
  const state: FilterState = { ...EMPTY_FILTERS };
  for (const key of FILTER_KEYS) state[key] = params.get(key) ?? '';
  state.tags = params.getAll('tags').join(',');
  state.sort = params.get('sort') ?? 'newest';
  return state;
}

function filtersToParams(state: FilterState): URLSearchParams {
  const next = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    if (key === 'sort') continue;
    const value = state[key].trim();
    if (value) next.set(key, value);
  }
  const tags = state.tags.trim();
  if (tags) next.set('tags', tags);
  if (state.q.trim() && state.sort === 'relevance') next.set('sort', 'relevance');
  return next;
}

function appendDiscoveryParams(qs: URLSearchParams, params: URLSearchParams): void {
  for (const key of FILTER_KEYS) {
    const value = params.get(key);
    if (value) qs.set(key, value);
  }
  const tags = params
    .getAll('tags')
    .flatMap((value) => value.split(','))
    .map((value) => value.trim())
    .filter(Boolean);
  if (tags.length > 0) qs.set('tags', tags.join(','));
}

function tagList(value: string): string[] {
  return value
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
}

export function buildJobsApiQuery(params: URLSearchParams, limit = PAGE_SIZE): URLSearchParams {
  const qs = new URLSearchParams();
  appendDiscoveryParams(qs, params);
  const pageRaw = Number(params.get('page') ?? '1');
  const page = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  if (page > 1) qs.set('offset', String((page - 1) * limit));
  qs.set('limit', String(limit));
  return qs;
}

export function feedUrl(params: URLSearchParams): string {
  const qs = new URLSearchParams();
  appendDiscoveryParams(qs, params);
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
  const [openJobId, setOpenJobId] = useState<string | null>(null);
  const lastWritten = useRef<string | null>(null);
  const sentinel = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const key = searchParams.toString();
    if (lastWritten.current === key) return;
    lastWritten.current = key;
    setDraft(readFilters(searchParams));
  }, [searchParams]);

  const filters = readFilters(searchParams);
  const targetPage = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  // The page number is the resume point, not part of the query: appended pages keep the same key.
  const discoveryParams = new URLSearchParams(searchParams);
  discoveryParams.delete('page');
  const apiQuery = buildJobsApiQuery(discoveryParams);

  const jobsQuery = useInfiniteQuery({
    queryKey: ['jobs', apiQuery.toString()],
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams(apiQuery);
      if (pageParam > 0) qs.set('offset', String(pageParam));
      return api<JobList>(`/v1/jobs?${qs.toString()}`);
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage) => {
      const next = lastPage.pagination.offset + lastPage.pagination.limit;
      return next < lastPage.pagination.total ? next : undefined;
    },
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  const jobs = jobsQuery.data?.pages.flatMap((pageData) => pageData.data) ?? [];
  const total = jobsQuery.data?.pages[0]?.pagination.total ?? 0;
  const loadedPages = jobsQuery.data?.pages.length ?? 0;

  // Restore a shared ?page=N by loading forward until that page is reached.
  useEffect(() => {
    if (loadedPages >= targetPage) return;
    if (!jobsQuery.hasNextPage || jobsQuery.isFetchingNextPage) return;
    void jobsQuery.fetchNextPage();
  }, [loadedPages, targetPage, jobsQuery.hasNextPage, jobsQuery.isFetchingNextPage, jobsQuery.fetchNextPage]);

  // Keep the URL at the last loaded page so a reload resumes the feed.
  useEffect(() => {
    if (jobsQuery.isPlaceholderData || jobsQuery.isPending) return;
    if (loadedPages <= targetPage) return;
    const next = new URLSearchParams(searchParams);
    next.set('page', String(loadedPages));
    setSearchParams(next, { replace: true });
  }, [loadedPages, targetPage, jobsQuery.isPlaceholderData, jobsQuery.isPending, searchParams, setSearchParams]);

  useEffect(() => {
    const node = sentinel.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries.some((entry) => entry.isIntersecting) &&
          jobsQuery.hasNextPage &&
          !jobsQuery.isFetchingNextPage &&
          !jobsQuery.isFetchNextPageError
        ) {
          void jobsQuery.fetchNextPage();
        }
      },
      { rootMargin: '400px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [
    jobsQuery.hasNextPage,
    jobsQuery.isFetchingNextPage,
    jobsQuery.isFetchNextPageError,
    jobsQuery.fetchNextPage,
  ]);

  const commit = (next: FilterState, replace = false) => {
    const params = filtersToParams(next);
    lastWritten.current = params.toString();
    setDraft(next);
    setOpenJobId(null);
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
    setOpenJobId(null);
    setSearchParams(new URLSearchParams());
    setAdvancedOpen(false);
  };

  const removeChip = (key: keyof FilterState, value?: string) => {
    const next = withDraft({});
    if (key === 'tags' && value !== undefined) {
      next.tags = tagList(next.tags)
        .filter((tag) => tag !== value)
        .join(',');
    } else {
      next[key] = '';
    }
    commit(next);
  };

  const toggleTag = (tag: string) => {
    const tags = tagList(filters.tags);
    const nextTags = tags.includes(tag) ? tags.filter((item) => item !== tag) : [...tags, tag];
    commit(withDraft({ tags: nextTags.join(',') }));
  };

  const chips: Array<{ key: keyof FilterState; value?: string; label: string }> = [];
  if (filters.q) chips.push({ key: 'q', label: `Search: ${filters.q}` });
  if (filters.remote_type) {
    chips.push({
      key: 'remote_type',
      label: `Remote: ${remoteTypeLabel(filters.remote_type as RemoteType)}`,
    });
  }
  if (filters.employment_type) {
    chips.push({
      key: 'employment_type',
      label: `Type: ${employmentTypeLabel(filters.employment_type as EmploymentType)}`,
    });
  }
  for (const tag of tagList(filters.tags)) chips.push({ key: 'tags', value: tag, label: `Tag: ${tag}` });
  if (filters.min_salary) chips.push({ key: 'min_salary', label: `Min salary: ${filters.min_salary}` });
  if (filters.location_restriction) {
    chips.push({ key: 'location_restriction', label: `Location: ${filters.location_restriction}` });
  }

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

  const activeCount = chips.length;
  const mobileFilterCount = chips.filter((chip) => chip.key !== 'q').length;
  const advancedCount =
    tagList(filters.tags).length + (filters.min_salary ? 1 : 0) + (filters.location_restriction ? 1 : 0);
  const activeTags = new Set(tagList(filters.tags));

  return (
    <div>
      <section className="mb-6 overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-700 px-5 py-8 text-white shadow-sm sm:px-8 sm:py-10">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Remote jobs</h1>
        <p className="mt-1 max-w-2xl text-sm text-emerald-50">
          Find your next remote job from companies hiring remotely, updated daily.
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            applyFilters();
          }}
          className="mt-5 flex flex-col gap-2 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <Input
              aria-label="Search jobs"
              className="h-11 border-transparent bg-white pl-9 text-slate-900 shadow-md"
              placeholder="Search by title, company or tag…"
              value={draft.q}
              onChange={(event) => setDraft({ ...draft, q: event.target.value })}
            />
          </div>
          <Link
            to={user ? '/console' : '/login'}
            state={user ? undefined : { returnTo: '/console' }}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg bg-white px-4 text-sm font-semibold text-emerald-700 no-underline shadow-md hover:bg-emerald-50"
          >
            Post a job
          </Link>
        </form>
      </section>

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
                onClick={() => commit(withDraft({ q: '' }), true)}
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
            Filters{mobileFilterCount > 0 ? ` (${mobileFilterCount})` : ''}
          </Button>
        </div>

        <div
          data-testid="filter-controls"
          className={`mt-2 flex flex-wrap items-center gap-2 ${mobileOpen ? '' : 'hidden lg:flex'}`}
        >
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
          <p className="text-sm text-slate-600" data-testid="job-count" aria-live="polite">
            {jobsQuery.isError
              ? 'Could not load jobs'
              : jobsQuery.data
                ? `Showing ${jobs.length} of ${total} ${total === 1 ? 'job' : 'jobs'}${
                    filters.q ? ` matching “${filters.q}”` : ''
                  }`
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
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white" role="status">
            <span className="sr-only">Loading jobs</span>
            {Array.from({ length: 8 }, (_, index) => (
              <div
                key={index}
                className="flex items-center gap-3 border-b border-slate-100 p-3 last:border-b-0"
              >
                <Skeleton className="h-10 w-10 rounded-lg" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3.5 w-1/3" />
                  <Skeleton className="h-3 w-1/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
                <Skeleton className="hidden h-7 w-16 sm:block" />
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
            className={
              jobsQuery.isFetching && !jobsQuery.isFetchingNextPage
                ? 'opacity-60 transition-opacity'
                : undefined
            }
            aria-busy={jobsQuery.isFetching}
          >
            {jobs.length === 0 ? (
              <div className="card p-10 text-center">
                <Search className="mx-auto mb-2 h-6 w-6 text-slate-400" aria-hidden="true" />
                <h2 className="font-semibold text-slate-800">No jobs found</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Try broadening your search or clearing filters.
                </p>
                <Button
                  variant="secondary"
                  className="mt-4"
                  onClick={() => (activeCount > 0 ? clearFilters() : void jobsQuery.refetch())}
                >
                  {activeCount > 0 ? 'Clear filters' : 'Retry'}
                </Button>
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white" data-testid="job-list">
                {jobs.map((job) => (
                  <JobRow
                    key={job.id}
                    job={job}
                    expanded={openJobId === job.id}
                    onToggle={() => setOpenJobId((current) => (current === job.id ? null : job.id))}
                    activeTags={activeTags}
                    onTagClick={toggleTag}
                    saved={savedIds.has(job.id)}
                    onToggleSave={() => void handleToggleSave(job.id)}
                  />
                ))}
              </div>
            )}

            {jobs.length > 0 && (
              <div ref={sentinel} className="mt-4 flex flex-col items-center gap-2">
                {jobsQuery.hasNextPage && (
                  <Button
                    variant="secondary"
                    loading={jobsQuery.isFetchingNextPage}
                    onClick={() => void jobsQuery.fetchNextPage()}
                  >
                    Load more
                  </Button>
                )}
                {jobsQuery.isFetchNextPageError && (
                  <p className="text-sm text-rose-700">
                    Could not load more jobs.{' '}
                    <button
                      type="button"
                      className="font-medium underline"
                      onClick={() => void jobsQuery.fetchNextPage()}
                    >
                      Retry
                    </button>
                  </p>
                )}
                {!jobsQuery.hasNextPage && (
                  <p className="text-sm text-slate-500">You've reached the end.</p>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
