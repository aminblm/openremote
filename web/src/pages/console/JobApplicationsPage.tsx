import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft } from 'lucide-react';
import { api, errorMessage } from '../../api/client';
import type { Application, Job } from '../../api/types';
import { useConsoleContext } from './ConsoleLayout';
import { Alert, Badge, LinkButton, PageHeader, Spinner, Tabs } from '../../components/ui';
import { APPLICATION_STATUS_TONE, applicationStatusLabel, formatDate } from '../../lib/format';

type Filter = 'all' | Application['status'];
const FILTERS: Filter[] = ['all', 'submitted', 'withdrawn', 'rejected', 'hired'];

export function JobApplicationsPage() {
  const { companyId } = useConsoleContext();
  const { jobId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get('status');
  const status: Filter = FILTERS.includes(raw as Filter) ? (raw as Filter) : 'all';

  const jobQuery = useQuery({
    queryKey: ['job', jobId],
    queryFn: () => api<Job>(`/v1/jobs/${jobId}`),
  });
  const query = useQuery({
    queryKey: ['job-applications', jobId, status],
    queryFn: () => api<{ data: Application[] }>(`/v1/jobs/${jobId}/applications?status=${status}`),
  });

  return (
    <div>
      <Link
        to={`/console/${companyId}/jobs`}
        className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        Back to Jobs
      </Link>
      <PageHeader
        title={jobQuery.data ? `Applicants — ${jobQuery.data.title}` : 'Applicants'}
        description="Applications submitted through openremote for this Job."
      />

      <div className="mb-4">
        <Tabs
          label="Filter applications by status"
          value={status}
          onChange={(value) => {
            const next = new URLSearchParams(searchParams);
            if (value === 'all') next.delete('status');
            else next.set('status', value);
            setSearchParams(next);
          }}
          tabs={FILTERS.map((value) => ({
            value,
            label: value === 'all' ? 'All' : applicationStatusLabel(value),
          }))}
        />
      </div>

      {query.isLoading && <Spinner label="Loading applications" />}
      {query.isError && <Alert>{errorMessage(query.error)}</Alert>}
      {query.data && query.data.data.length === 0 && (
        <div className="card p-8 text-center text-sm text-slate-600">
          No applications in this view.
        </div>
      )}
      {query.data && query.data.data.length > 0 && (
        <ul className="card divide-y divide-slate-100">
          {query.data.data.map((application) => (
            <li key={application.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-slate-900">{application.profile.display_name}</p>
                <p className="truncate text-sm text-slate-600">{application.applicant_email}</p>
                <p className="text-xs text-slate-500">Applied {formatDate(application.created_at)}</p>
              </div>
              <Badge tone={APPLICATION_STATUS_TONE[application.status]}>
                {applicationStatusLabel(application.status)}
              </Badge>
              <LinkButton
                href={`/console/${companyId}/jobs/${jobId}/applications/${application.id}`}
                variant="secondary"
                size="sm"
              >
                View application
              </LinkButton>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
