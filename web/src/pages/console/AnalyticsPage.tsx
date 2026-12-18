import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../../api/client';
import type { Analytics } from '../../api/types';
import { useConsoleContext } from './ConsoleLayout';
import { Alert, Badge, PageHeader, Spinner, Tabs, cn } from '../../components/ui';
import { JOB_STATUS_TONE, jobStatusLabel } from '../../lib/format';

type Metric = 'views' | 'apply_clicks' | 'applications';
const METRICS: Array<{ value: Metric; label: string; totalKey: 'views' | 'apply_clicks' | 'applications' }> = [
  { value: 'views', label: 'Views', totalKey: 'views' },
  { value: 'apply_clicks', label: 'Apply clicks', totalKey: 'apply_clicks' },
  { value: 'applications', label: 'Applications', totalKey: 'applications' },
];
const DAY_OPTIONS: Array<7 | 30 | 90> = [7, 30, 90];

function BarChart({ data, metric }: { data: Analytics['series']; metric: Metric }) {
  const width = 720;
  const height = 240;
  const padLeft = 40;
  const padRight = 12;
  const padTop = 16;
  const padBottom = 32;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;
  const max = Math.max(1, ...data.map((point) => point[metric]));
  const step = innerW / Math.max(1, data.length);
  const barW = Math.max(2, step * 0.65);
  const labelEvery = data.length > 30 ? 15 : data.length > 7 ? 7 : 1;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`${METRICS.find((m) => m.value === metric)?.label} over time`}
      className="h-auto w-full"
      data-testid="analytics-chart"
    >
      <line x1={padLeft} y1={padTop + innerH} x2={width - padRight} y2={padTop + innerH} stroke="#cbd5e1" strokeWidth="1" />
      <line x1={padLeft} y1={padTop} x2={padLeft} y2={padTop + innerH} stroke="#cbd5e1" strokeWidth="1" />
      <text x={padLeft - 6} y={padTop + 4} textAnchor="end" fontSize="10" fill="#64748b">
        {max}
      </text>
      <text x={padLeft - 6} y={padTop + innerH} textAnchor="end" fontSize="10" fill="#64748b">
        0
      </text>
      {data.map((point, index) => {
        const value = point[metric];
        const barH = (value / max) * innerH;
        const x = padLeft + index * step + (step - barW) / 2;
        const y = padTop + innerH - barH;
        return (
          <g key={point.date}>
            <rect x={x} y={y} width={barW} height={barH} rx="1.5" fill="#059669">
              <title>{`${point.date}: ${value}`}</title>
            </rect>
            {(index % labelEvery === 0 || index === data.length - 1) && (
              <text
                x={x + barW / 2}
                y={height - 10}
                textAnchor="middle"
                fontSize="10"
                fill="#64748b"
              >
                {point.date.slice(5)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function AnalyticsPage() {
  const { companyId } = useConsoleContext();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawDays = Number(searchParams.get('days'));
  const days: 7 | 30 | 90 = DAY_OPTIONS.includes(rawDays as 7 | 30 | 90) ? (rawDays as 7 | 30 | 90) : 30;
  const [metric, setMetric] = useState<Metric>('views');

  const query = useQuery({
    queryKey: ['analytics', companyId, days],
    queryFn: () => api<Analytics>(`/v1/companies/${companyId}/analytics?days=${days}`),
  });

  const cards = query.data
    ? [
        { label: 'Views', value: query.data.totals.views },
        { label: 'Apply clicks', value: query.data.totals.apply_clicks },
        { label: 'Applications', value: query.data.totals.applications },
        { label: 'Saves', value: query.data.totals.saves },
      ]
    : [];

  return (
    <div>
      <PageHeader
        title="Analytics"
        description="How seekers find and engage with your Jobs."
        actions={
          <Tabs
            label="Analytics window"
            value={String(days)}
            onChange={(value) => {
              const next = new URLSearchParams(searchParams);
              next.set('days', value);
              setSearchParams(next);
            }}
            tabs={DAY_OPTIONS.map((option) => ({ value: String(option), label: `Last ${option} days` }))}
          />
        }
      />

      {query.isLoading && <Spinner label="Loading analytics" />}
      {query.isError && <Alert>{errorMessage(query.error)}</Alert>}
      {query.data && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map((card) => (
              <div key={card.label} className="card p-5">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{card.label}</p>
                <p className="mt-1 text-2xl font-bold text-slate-900" data-testid={`metric-${card.label.toLowerCase().replace(/\s+/g, '-')}`}>
                  {card.value.toLocaleString()}
                </p>
              </div>
            ))}
          </div>

          <section className="card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">Daily activity</h2>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Chart metric">
                {METRICS.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    aria-pressed={metric === m.value}
                    onClick={() => setMetric(m.value)}
                    className={cn(
                      'rounded-md px-3 py-1.5 text-xs font-medium',
                      metric === m.value ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            <BarChart data={query.data.series} metric={metric} />
          </section>

          <section className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Per-Job performance</caption>
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Job</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Views</th>
                  <th className="px-4 py-3 text-right font-medium">Apply clicks</th>
                  <th className="px-4 py-3 text-right font-medium">Applications</th>
                  <th className="px-4 py-3 text-right font-medium">Saves</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {query.data.jobs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                      No Jobs yet.
                    </td>
                  </tr>
                )}
                {query.data.jobs.map((job) => (
                  <tr key={job.job_id}>
                    <td className="px-4 py-3 font-medium text-slate-900">{job.title}</td>
                    <td className="px-4 py-3">
                      <Badge tone={JOB_STATUS_TONE[job.status]}>{jobStatusLabel(job.status)}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{job.views}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{job.apply_clicks}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{job.applications}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{job.saves}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <p className="text-xs text-slate-500">First-party, aggregate-only analytics.</p>
        </div>
      )}
    </div>
  );
}
