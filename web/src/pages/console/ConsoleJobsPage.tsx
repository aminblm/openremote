import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../../api/client';
import type { Job } from '../../api/types';
import { JobStatusBadge, FeaturedBadge } from '../../components/JobCard';
import { useConsoleContext } from './ConsoleLayout';
import {
  Alert,
  Button,
  ConfirmDialog,
  EmptyState,
  LinkButton,
  PageHeader,
  Spinner,
  Tabs,
  useToast,
} from '../../components/ui';
import { formatDate } from '../../lib/format';

type StatusFilter = 'all' | 'draft' | 'published' | 'expired' | 'closed' | 'hidden';
const STATUSES: StatusFilter[] = ['all', 'draft', 'published', 'expired', 'closed', 'hidden'];

export function ConsoleJobsPage() {
  const { companyId } = useConsoleContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawStatus = searchParams.get('status');
  const statusFilter: StatusFilter = STATUSES.includes(rawStatus as StatusFilter)
    ? (rawStatus as StatusFilter)
    : 'all';
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [closing, setClosing] = useState<Job | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['manage-jobs', companyId],
    queryFn: () => api<{ data: Job[] }>(`/v1/companies/${companyId}/manage/jobs`),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['manage-jobs', companyId] });

  const runAction = async (jobId: string, action: 'publish' | 'close' | 'feature' | 'unfeature') => {
    setBusyId(jobId);
    try {
      await api<Job>(`/v1/jobs/${jobId}/${action}`, { method: 'POST' });
      await refresh();
      const labels = {
        publish: 'Job published',
        close: 'Job closed',
        feature: 'Job featured',
        unfeature: 'Job unfeatured',
      } as const;
      notify(labels[action]);
    } catch (error) {
      notify(errorMessage(error), 'error');
    } finally {
      setBusyId(null);
      setClosing(null);
    }
  };

  const jobs = query.data?.data ?? [];
  const visible = statusFilter === 'all' ? jobs : jobs.filter((job) => job.status === statusFilter);

  return (
    <div>
      <PageHeader
        title="Jobs"
        description="Create, edit, publish and feature your Company's Jobs."
        actions={
          <LinkButton href={`/console/${companyId}/jobs/new`} variant="primary">
            New Job
          </LinkButton>
        }
      />

      <div className="mb-4">
        <Tabs
          label="Filter jobs by status"
          value={statusFilter}
          onChange={(value) => {
            const next = new URLSearchParams(searchParams);
            if (value === 'all') next.delete('status');
            else next.set('status', value);
            setSearchParams(next);
          }}
          tabs={STATUSES.map((status) => ({
            value: status,
            label: status === 'all' ? 'All' : status.charAt(0).toUpperCase() + status.slice(1),
          }))}
        />
      </div>

      {query.isLoading && <Spinner label="Loading jobs" />}
      {query.isError && <Alert>{errorMessage(query.error)}</Alert>}
      {query.data && visible.length === 0 && (
        <EmptyState title={jobs.length === 0 ? 'No Jobs yet' : 'No Jobs with this status'}>
          {jobs.length === 0 && <p>Create your first Job to start reaching candidates.</p>}
        </EmptyState>
      )}
      {visible.length > 0 && (
        <div className="space-y-4">
          {visible.map((job) => {
            const busy = busyId === job.id;
            const featuredWindowOpen = Boolean(
              job.featured_until && new Date(job.featured_until).getTime() > Date.now(),
            );
            return (
              <article key={job.id} className="card p-5" data-testid="console-job-card">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-slate-900">
                        {['published', 'expired', 'closed'].includes(job.status) ? (
                          <Link to={`/jobs/${job.id}`} className="text-slate-900 no-underline hover:text-emerald-700">
                            {job.title}
                          </Link>
                        ) : (
                          job.title
                        )}
                      </h2>
                      <JobStatusBadge status={job.status} />
                      {job.featured && <FeaturedBadge />}
                      {job.featured_until && !job.featured && job.status !== 'hidden' && (
                        <span className="text-xs text-slate-500">Featured window paused until {formatDate(job.featured_until)}</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      Expires {formatDate(job.expires_at)} · Updated {formatDate(job.updated_at)}
                      {job.featured_until ? ` · Featured until ${formatDate(job.featured_until)}` : ''}
                    </p>
                  </div>
                </div>

                {job.status === 'hidden' && (
                  <p className="mt-3 text-sm text-slate-600">
                    This Job was hidden by an Admin and is read-only while hidden.
                  </p>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {job.status !== 'hidden' && (
                    <LinkButton href={`/console/${companyId}/jobs/${job.id}/edit`} variant="secondary" size="sm">
                      Edit
                    </LinkButton>
                  )}
                  {(job.status === 'draft' || job.status === 'expired') && (
                    <Button size="sm" loading={busy} onClick={() => void runAction(job.id, 'publish')}>
                      Publish
                    </Button>
                  )}
                  {job.status === 'published' && (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => setClosing(job)}>
                      Close
                    </Button>
                  )}
                  {job.status === 'published' && !featuredWindowOpen && (
                    <Button size="sm" variant="outline" loading={busy} onClick={() => void runAction(job.id, 'feature')}>
                      Feature
                    </Button>
                  )}
                  {job.status !== 'hidden' && featuredWindowOpen && (
                    <Button size="sm" variant="ghost" loading={busy} onClick={() => void runAction(job.id, 'unfeature')}>
                      Unfeature
                    </Button>
                  )}
                  {job.status !== 'hidden' && (
                    <Link
                      to={`/console/${companyId}/jobs/${job.id}/applications`}
                      className="ml-auto text-sm font-medium text-emerald-700"
                    >
                      Applicants
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={closing !== null}
        onClose={() => setClosing(null)}
        onConfirm={() => {
          if (closing) void runAction(closing.id, 'close');
        }}
        title="Close this job?"
        confirmLabel="Close job"
        loading={busyId !== null}
      >
        <p>
          Closing “{closing?.title}” removes it from public search and Job detail pages. It will remain visible to your
          Company in the console and cannot be published again. Candidates can still view it by URL with a closed
          badge.
        </p>
      </ConfirmDialog>
    </div>
  );
}
