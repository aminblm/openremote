import { Link } from 'react-router-dom';
import { Bookmark, MapPin, Sparkles } from 'lucide-react';
import type { Job } from '../api/types';
import {
  employmentTypeLabel,
  formatDate,
  formatSalary,
  JOB_STATUS_TONE,
  jobStatusLabel,
  remoteTypeLabel,
} from '../lib/format';
import { Badge, Button } from './ui';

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
  return (
    <article className="card flex flex-col gap-3 p-5" data-testid="job-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold leading-snug">
              <Link to={`/jobs/${job.id}`} className="text-slate-900 no-underline hover:text-emerald-700">
                {job.title}
              </Link>
            </h2>
            {job.featured && job.status === 'published' && <FeaturedBadge />}
            {showStatus && <JobStatusBadge status={job.status} />}
          </div>
          <p className="text-sm font-medium text-slate-700">{job.company.name}</p>
        </div>
        {onToggleSave && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={saved ? `Unsave ${job.title}` : `Save ${job.title}`}
            aria-pressed={Boolean(saved)}
            onClick={onToggleSave}
            className={saved ? 'text-emerald-700' : ''}
          >
            <Bookmark className="h-4 w-4" fill={saved ? 'currentColor' : 'none'} aria-hidden="true" />
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <Badge tone="sky">{remoteTypeLabel(job.remote_type)}</Badge>
        <Badge>{employmentTypeLabel(job.employment_type)}</Badge>
        {job.seniority && <Badge>{job.seniority}</Badge>}
        <span className="inline-flex items-center gap-1">
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
          {job.location_restriction}
        </span>
      </div>

      <p className="line-clamp-2 text-sm text-slate-600">{job.description}</p>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium text-slate-800">
          {salary ?? <span className="font-normal text-slate-500">Salary not disclosed</span>}
        </span>
        <span className="text-xs text-slate-500">
          {job.status === 'published' && job.published_at
            ? `Published ${formatDate(job.published_at)}`
            : job.expires_at
              ? `Expires ${formatDate(job.expires_at)}`
              : null}
        </span>
      </div>

      {job.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {job.tags.map((tag) => (
            <span key={tag} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
              {tag}
            </span>
          ))}
        </div>
      )}
    </article>
  );
}
