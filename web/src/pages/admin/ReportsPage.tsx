import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EyeOff, RotateCcw } from 'lucide-react';
import { api, errorMessage } from '../../api/client';
import type { Report } from '../../api/types';
import { Alert, Badge, Button, EmptyState, Spinner, Tabs, useToast } from '../../components/ui';
import { formatDate } from '../../lib/format';

type ReportTab = 'open' | 'resolved' | 'dismissed' | 'all';
const TABS: ReportTab[] = ['open', 'resolved', 'dismissed', 'all'];

const REASON_LABELS: Record<Report['reason'], string> = {
  spam: 'Spam',
  fraud: 'Fraud or scam',
  offensive: 'Offensive content',
  misleading: 'Misleading',
  other: 'Other',
};

const REPORT_STATUS_TONE: Record<Report['status'], 'amber' | 'green' | 'slate'> = {
  open: 'amber',
  resolved: 'green',
  dismissed: 'slate',
};

export function ReportsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('status');
  const tab: ReportTab = TABS.includes(rawTab as ReportTab) ? (rawTab as ReportTab) : 'open';
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['admin-reports', tab],
    queryFn: () => api<{ data: Report[] }>(`/v1/admin/reports?status=${tab}`),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin-reports'] });

  const run = async (key: string, action: () => Promise<unknown>, message: string) => {
    setBusyKey(key);
    try {
      await action();
      await refresh();
      notify(message);
    } catch (error) {
      notify(errorMessage(error), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const setReportStatus = (report: Report, status: 'resolved' | 'dismissed') =>
    run(
      `${report.id}:${status}`,
      () => api<Report>(`/v1/admin/reports/${report.id}`, { method: 'PATCH', body: { status } }),
      status === 'resolved' ? 'Report resolved' : 'Report dismissed',
    );

  const setHidden = (report: Report, hide: boolean) =>
    run(
      `${report.id}:${hide ? 'hide' : 'restore'}`,
      () => api(`/v1/admin/jobs/${report.job_id}/${hide ? 'hide' : 'restore'}`, { method: 'POST' }),
      hide ? 'Job hidden' : 'Job restored',
    );

  return (
    <div>
      <div className="mb-4">
        <Tabs
          label="Filter reports by status"
          value={tab}
          onChange={(value) => {
            const next = new URLSearchParams(searchParams);
            if (value === 'open') next.delete('status');
            else next.set('status', value);
            setSearchParams(next);
          }}
          tabs={TABS.map((value) => ({
            value,
            label: value.charAt(0).toUpperCase() + value.slice(1),
          }))}
        />
      </div>

      {query.isLoading && <Spinner label="Loading reports" />}
      {query.isError && <Alert>{errorMessage(query.error)}</Alert>}
      {query.data && query.data.data.length === 0 && (
        <EmptyState title={tab === 'open' ? 'No open reports' : 'No reports in this view'}>
          <p>Reports submitted by Users appear here for moderation.</p>
        </EmptyState>
      )}
      {query.data && query.data.data.length > 0 && (
        <div className="space-y-4">
          {query.data.data.map((report) => (
            <article key={report.id} className="card p-5" data-testid="report-card">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold text-slate-900">
                      {report.job.hidden ? (
                        <span>{report.job.title}</span>
                      ) : (
                        <Link to={`/jobs/${report.job.id}`} className="text-slate-900 hover:text-emerald-700">
                          {report.job.title}
                        </Link>
                      )}
                    </h2>
                    <Badge tone={REPORT_STATUS_TONE[report.status]}>
                      {report.status.charAt(0).toUpperCase() + report.status.slice(1)}
                    </Badge>
                    {report.job.hidden && (
                      <Badge tone="rose">
                        <EyeOff className="mr-1 h-3 w-3" aria-hidden="true" />
                        Hidden
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-slate-600">{report.job.company_name}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Reported {formatDate(report.created_at)} by{' '}
                    {report.reporter ? (
                      <Link to={`/admin/users?email=${encodeURIComponent(report.reporter.email ?? '')}`}>
                        {report.reporter.email ?? 'Unknown user'}
                      </Link>
                    ) : (
                      'a deleted User'
                    )}
                  </p>
                </div>
                <Badge tone="sky">{REASON_LABELS[report.reason]}</Badge>
              </div>

              {report.comment && (
                <p className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                  {report.comment}
                </p>
              )}

              {report.status !== 'open' && report.resolved_at && (
                <p className="mt-2 text-xs text-slate-500">
                  Closed {formatDate(report.resolved_at)}
                </p>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {report.status === 'open' && (
                  <>
                    <Button
                      size="sm"
                      loading={busyKey === `${report.id}:resolved`}
                      onClick={() => void setReportStatus(report, 'resolved')}
                    >
                      Resolve
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={busyKey === `${report.id}:dismissed`}
                      onClick={() => void setReportStatus(report, 'dismissed')}
                    >
                      Dismiss
                    </Button>
                  </>
                )}
                {report.job.hidden ? (
                  <Button
                    size="sm"
                    variant="outline"
                    loading={busyKey === `${report.id}:restore`}
                    onClick={() => void setHidden(report, false)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Restore job
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    loading={busyKey === `${report.id}:hide`}
                    onClick={() => void setHidden(report, true)}
                  >
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                    Hide job
                  </Button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
