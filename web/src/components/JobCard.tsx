import { Link } from 'react-router-dom';
import { Bookmark, MapPin, Sparkles } from 'lucide-react';
import type { Job } from '../api/types';
import {
  employmentTypeLabel,
  formatDateTime,
  formatRelativeDate,
  formatSalary,
  JOB_STATUS_TONE,
  jobStatusLabel,
  remoteTypeLabel,
} from '../lib/format';
import { Badge, Button, cn } from './ui';

export function FeaturedBadge() {
  return (
    <Badge tone="violet">
      <Sparkles className="mr-1 h-3 w-3" aria-hidden="true" />
      Featured
    </Badge>
  );
}

export function JobStatusBadge({ status }: { status: Job['status'] }) {
  if (status === 'published') return null;
  return <Badge tone={JOB_STATUS_TONE[status]}>{jobStatusLabel(status)}</Badge>;
}

function jobDate(job: Job): { iso: string; prefix: string } | null {
  if (job.status === 'published' && job.published_at) return { iso: job.published_at, prefix: '' };
  if (job.expires_at) return { iso: job.expires_at, prefix: 'Expires ' };
  return null;
}

export function JobCard({
  job,
  saved,
  onToggleSave,
  showStatus = false,
}: {
  job: Job;
  saved?: boolean;
  onToggleSave?: () => void;
  showStatus?: boolean;
}) {
  const salary = formatSalary(job.salary);
  const date = jobDate(job);

  return (
    <article
      className="card relative flex h-full flex-col gap-2 p-4 transition-shadow hover:border-slate-300 hover:shadow-md"
      data-testid="job-card"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="line-clamp-2 text-base font-semibold leading-snug">
              <Link
                to={`/jobs/${job.id}`}
                className="text-slate-900 no-underline after:absolute after:inset-0 after:content-[''] hover:text-emerald-700"
              >
                {job.title}
              </Link>
            </h2>
            {job.featured && job.status === 'published' && <FeaturedBadge />}
            {showStatus && <JobStatusBadge status={job.status} />}
          </div>
          <p className="mt-0.5 truncate text-sm font-medium text-slate-700">{job.company.name}</p>
        </div>
        {onToggleSave && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={saved ? `Unsave ${job.title}` : `Save ${job.title}`}
            aria-pressed={Boolean(saved)}
            onClick={onToggleSave}
            className={cn('relative z-10 shrink-0', saved && 'text-emerald-700')}
          >
            <Bookmark className="h-4 w-4" fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
        <Badge tone="sky">{remoteTypeLabel(job.remote_type)}</Badge>
        <Badge>{employmentTypeLabel(job.employment_type)}</Badge>
        {job.seniority && <Badge>{job.seniority}</Badge>}
        <span className="inline-flex min-w-0 items-center gap-1">
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{job.location_restriction}</span>
        </span>
      </div>

      {job.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {job.tags.slice(0, 3).map((tag) => (
            <span key={tag} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
              {tag}
            </span>
          ))}
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
        {salary ? (
          <span className="text-sm font-medium text-slate-800">{salary}</span>
        ) : (
          <span />
        )}
        {date && (
          <span className="text-slate-500">
            {date.prefix}
            <time dateTime={date.iso} title={formatDateTime(date.iso)}>
              {formatRelativeDate(date.iso)}
            </time>
          </span>
        )}
      </div>
    </article>
  );
}
