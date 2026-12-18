import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Building2, Search } from 'lucide-react';
import { api, errorMessage } from '../api/client';
import type { CompanyDirectoryEntry, Pagination } from '../api/types';
import { initials, websiteHost } from '../lib/format';
import { Alert, Button, Field, Input, PageHeader, PaginationBar, Select, Spinner } from '../components/ui';

const PAGE_SIZE = 20;

export function CompanyLogo({
  name,
  logoUrl,
  size = 'md',
}: {
  name: string;
  logoUrl: string | null;
  size?: 'sm' | 'md' | 'lg';
}) {
  const classes = size === 'lg' ? 'h-16 w-16 text-xl' : size === 'sm' ? 'h-9 w-9 text-xs' : 'h-12 w-12 text-base';
  return (
    <div className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-emerald-50 font-semibold text-emerald-700 ${classes}`}>
      {logoUrl ? (
        <img src={logoUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        <span aria-hidden="true">{initials(name)}</span>
      )}
    </div>
  );
}

export function CompaniesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const qParam = searchParams.get('q') ?? '';
  const sort = searchParams.get('sort') === 'name' ? 'name' : 'jobs';
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  const [q, setQ] = useState(qParam);

  useEffect(() => setQ(qParam), [qParam]);

  const offset = (page - 1) * PAGE_SIZE;
  const qs = new URLSearchParams({ sort, limit: String(PAGE_SIZE), offset: String(offset) });
  if (qParam.trim()) qs.set('q', qParam.trim());

  const query = useQuery({
    queryKey: ['companies', qs.toString()],
    queryFn: () => api<{ data: CompanyDirectoryEntry[]; pagination: Pagination }>(`/v1/companies?${qs.toString()}`),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = new URLSearchParams();
    if (q.trim()) next.set('q', q.trim());
    if (sort === 'name') next.set('sort', 'name');
    setSearchParams(next);
  };

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (!value) next.delete(key);
      else next.set(key, value);
    }
    setSearchParams(next);
  };

  return (
    <div>
      <PageHeader
        title="Companies"
        description="Companies currently hiring for remote roles."
      />
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end">
        <form onSubmit={submit} className="flex flex-1 items-end gap-2" role="search">
          <Field label="Search companies" htmlFor="company-search" className="flex-1">
            <Input
              id="company-search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by company name"
            />
          </Field>
          <Button type="submit">
            <Search className="h-4 w-4" aria-hidden="true" />
            Search
          </Button>
        </form>
        <Field label="Sort by" htmlFor="company-sort" className="sm:w-48">
          <Select
            id="company-sort"
            value={sort}
            onChange={(e) => update({ sort: e.target.value === 'name' ? 'name' : null, page: null })}
          >
            <option value="jobs">Most live jobs</option>
            <option value="name">Name (A–Z)</option>
          </Select>
        </Field>
      </div>

      {query.isLoading && <Spinner label="Loading companies" />}
      {query.isError && <Alert>{errorMessage(query.error)}</Alert>}
      {query.data && (
        <>
          {query.data.data.length === 0 ? (
            <div className="card p-10 text-center">
              <Building2 className="mx-auto mb-2 h-6 w-6 text-slate-400" aria-hidden="true" />
              <h2 className="font-semibold text-slate-800">No companies found</h2>
              <p className="mt-1 text-sm text-slate-600">Only companies with at least one live job are listed.</p>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {query.data.data.map((company) => {
                const host = websiteHost(company.website);
                return (
                  <article key={company.id} className="card flex flex-col gap-3 p-5" data-testid="company-card">
                    <div className="flex items-center gap-3">
                      <CompanyLogo name={company.name} logoUrl={company.logo_url} />
                      <div className="min-w-0">
                        <h2 className="truncate font-semibold">
                          <Link to={`/companies/${company.id}`} className="text-slate-900 no-underline hover:text-emerald-700">
                            {company.name}
                          </Link>
                        </h2>
                        {host && <p className="truncate text-xs text-slate-500">{host}</p>}
                      </div>
                    </div>
                    <p className="mt-auto text-sm font-medium text-emerald-700">
                      {company.live_job_count} live {company.live_job_count === 1 ? 'job' : 'jobs'}
                    </p>
                  </article>
                );
              })}
            </div>
          )}
          <PaginationBar
            total={query.data.pagination.total}
            limit={PAGE_SIZE}
            offset={offset}
            onPage={(nextOffset) => update({ page: nextOffset === 0 ? null : String(nextOffset / PAGE_SIZE + 1) })}
          />
        </>
      )}
    </div>
  );
}
