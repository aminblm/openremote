import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../api/client';
import type { Application } from '../api/types';
import { Alert, Badge, Button, EmptyState, PageHeader, Spinner, useToast } from '../components/ui';
import { applicationStatusLabel, formatDate, jobStatusLabel } from '../lib/format';

const STATUS_TONE: Record<Application['status'], 'sky' | 'amber' | 'rose' | 'green'> = {
  submitted: 'sky',
  withdrawn: 'amber',
  rejected: 'rose',
  hired: 'green',
};

export function MyApplicationsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const query = useQuery({
    queryKey: ['my-applications'],
    queryFn: () => api<{ data: Application[] }>('/v1/me/applications'),
  });
  const withdraw = useMutation({
    mutationFn: (applicationId: string) =>
      api<Application>(`/v1/applications/${applicationId}/withdraw`, { method: 'POST' }),
    onSuccess: () => {
      notify('Application withdrawn');
      return queryClient.invalidateQueries({ queryKey: ['my-applications'] });
    },
    onError: (error) => notify(errorMessage(error), 'error'),
  });

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="My applications" description="Applications you submitted through openremote." />
      {query.isLoading && <Spinner label="Loading applications" />}
      {query.isError && <Alert>{errorMessage(query.error)}</Alert>}
      {query.data && query.data.data.length === 0 && (
        <EmptyState title="No applications yet">
          <p>
            Find a role in <Link to="/">remote jobs</Link> and apply directly on openremote.
          </p>
        </EmptyState>
      )}
      {query.data && query.data.data.length > 0 && (
        <div className="space-y-4">
          {query.data.data.map((application) => (
            <article key={application.id} className="card p-5" data-testid="application-card">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">
                    <Link to={`/jobs/${application.job.id}`} className="text-slate-900 hover:text-emerald-700">
                      {application.job.title}
                    </Link>
                  </h2>
                  <p className="text-sm text-slate-600">{application.job.company_name}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Applied {formatDate(application.created_at)} · Job status: {jobStatusLabel(application.job.status)}
                  </p>
                </div>
                <Badge tone={STATUS_TONE[application.status]}>{applicationStatusLabel(application.status)}</Badge>
              </div>

              <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm">
                <p className="font-medium text-slate-800">{application.profile.display_name}</p>
                {application.profile.headline && <p className="text-slate-600">{application.profile.headline}</p>}
                {application.profile.skills.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {application.profile.skills.map((skill) => (
                      <span key={skill} className="rounded bg-white px-2 py-0.5 text-xs text-slate-700">
                        {skill}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {application.cover_letter && (
                <div className="mt-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cover letter</h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{application.cover_letter}</p>
                </div>
              )}

              {application.status === 'submitted' && (
                <div className="mt-4">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={withdraw.isPending && withdraw.variables === application.id}
                    onClick={() => void withdraw.mutateAsync(application.id).catch(() => undefined)}
                  >
                    Withdraw application
                  </Button>
                  <span className="ml-2 text-xs text-slate-500">Withdrawing is final.</span>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
