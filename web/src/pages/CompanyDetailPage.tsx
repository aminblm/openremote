import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { api, errorMessage } from '../api/client';
import type { Company, Job } from '../api/types';
import { CompanyLogo } from './CompaniesPage';
import { JobCard } from '../components/JobCard';
import { Alert, PageHeader, Spinner } from '../components/ui';
import { websiteHost } from '../lib/format';

export function CompanyDetailPage() {
  const { id = '' } = useParams();
  const companyQuery = useQuery({
    queryKey: ['company', id],
    queryFn: () => api<Company>(`/v1/companies/${id}`),
  });
  const jobsQuery = useQuery({
    queryKey: ['company-jobs', id],
    queryFn: () => api<{ data: Job[] }>(`/v1/companies/${id}/jobs`),
  });

  if (companyQuery.isLoading || jobsQuery.isLoading) return <Spinner label="Loading company" />;
  if (companyQuery.isError) return <Alert>{errorMessage(companyQuery.error)}</Alert>;
  if (jobsQuery.isError) return <Alert>{errorMessage(jobsQuery.error)}</Alert>;
  const company = companyQuery.data!;
  const jobs = jobsQuery.data?.data ?? [];
  const host = websiteHost(company.website);

  return (
    <div>
      <div className="card mb-6 flex flex-col gap-4 p-6 sm:flex-row sm:items-center">
        <CompanyLogo name={company.name} logoUrl={company.logo_url} size="lg" />
        <div className="min-w-0 flex-1">
          <PageHeader title={company.name} />
          {company.website && (
            <a
              href={company.website}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm text-emerald-700"
            >
              {host ?? company.website}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </div>

      <h2 className="mb-3 text-lg font-semibold text-slate-900">Live jobs</h2>
      {jobs.length === 0 ? (
        <div className="card p-8 text-center text-sm text-slate-600">This company has no live jobs right now.</div>
      ) : (
        <div className="space-y-4">
          {jobs.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </div>
      )}
    </div>
  );
}
