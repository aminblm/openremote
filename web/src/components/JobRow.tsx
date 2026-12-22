import { useEffect, useId, useRef, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Banknote, Bookmark, ChevronDown, MapPin } from 'lucide-react';
import { api } from '../api/client';
import type { Job } from '../api/types';
import { useAuth } from '../auth';
import {
  employmentTypeLabel,
  formatDateTime,
  formatRelativeDate,
  formatSalary,
  initials,
  isFeaturedJob,
  jobDateLabel,
  remoteTypeLabel,
} from '../lib/format';
import { cn } from './ui';
import { FeaturedBadge } from './JobCard';

const AVATAR_TONES = [
  'bg-emerald-100 text-emerald-800',
  'bg-sky-100 text-sky-800',
  'bg-amber-100 text-amber-800',
  'bg-violet-100 text-violet-800',
  'bg-rose-100 text-rose-800',
  'bg-teal-100 text-teal-800',
  'bg-indigo-100 text-indigo-800',
  'bg-orange-100 text-orange-800',
];

function avatarTone(name: string): string {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

type ApplyTarget =
  | { kind: 'url'; href: string }
  | { kind: 'email'; href: string }
  | { kind: 'internal'; to: string };

function applyTarget(job: Job): ApplyTarget | null {
  if (job.apply_url) return { kind: 'url', href: job.apply_url };
  if (job.apply_email) return { kind: 'email', href: `mailto:${job.apply_email}` };
  if (job.accepts_applications) return { kind: 'internal', to: `/jobs/${job.id}/apply` };
  return null;
}

const APPLY_CLASS =
  'inline-flex items-center justify-center rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white no-underline hover:bg-emerald-700';

function ApplyAction({ job, className }: { job: Job; className?: string }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const target = applyTarget(job);
  if (!target) return null;

  const requireSignIn = (event: MouseEvent<HTMLAnchorElement>, returnTo: string) => {
    if (user) return false;
    event.preventDefault();
    navigate('/login', { state: { returnTo } });
    return true;
  };

  if (target.kind === 'internal') {
    return (
      <Link
        to={target.to}
        className={cn(APPLY_CLASS, className)}
        onClick={(event) => requireSignIn(event, target.to)}
      >
        Apply
      </Link>
    );
  }
  return (
    <a
      href={target.href}
      target={target.kind === 'url' ? '_blank' : undefined}
      rel={target.kind === 'url' ? 'noopener noreferrer' : undefined}
      className={cn(APPLY_CLASS, className)}
      onClick={(event) => requireSignIn(event, `/jobs/${job.id}`)}
    >
      Apply
    </a>
  );
}

function TagPills({
  tags,
  activeTags,
  onTagClick,
  className,
}: {
  tags: string[];
  activeTags: Set<string>;
  onTagClick: (tag: string) => void;
  className?: string;
}) {
  if (tags.length === 0) return null;
  const visible = tags.slice(0, 4);
  const extra = tags.length - visible.length;
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {visible.map((tag) => (
        <button
          key={tag}
          type="button"
          aria-pressed={activeTags.has(tag)}
          onClick={() => onTagClick(tag)}
          className={cn(
            'rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors',
            activeTags.has(tag)
              ? 'bg-emerald-600 text-white'
              : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-800',
          )}
        >
          {tag}
        </button>
      ))}
      {extra > 0 && <span className="text-[11px] text-slate-400">+{extra}</span>}
    </div>
  );
}

function JobMeta({ job, salary }: { job: Job; salary: string | null }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
      <span className="rounded-full bg-sky-100 px-2 py-0.5 font-medium text-sky-800">
        {remoteTypeLabel(job.remote_type)}
      </span>
      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
        {employmentTypeLabel(job.employment_type)}
      </span>
      <span className="inline-flex min-w-0 items-center gap-1">
        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{job.location_restriction}</span>
      </span>
      {salary && (
        <span className="inline-flex items-center gap-1 font-medium text-slate-700">
          <Banknote className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {salary}
        </span>
      )}
    </span>
  );
}

export function JobRow({
  job,
  expanded,
  onToggle,
  activeTags,
  onTagClick,
  saved,
  onToggleSave,
}: {
  job: Job;
  expanded: boolean;
  onToggle: () => void;
  activeTags: Set<string>;
  onTagClick: (tag: string) => void;
  saved?: boolean;
  onToggleSave?: () => void;
}) {
  const panelId = useId();
  const viewed = useRef(false);
  const date = jobDateLabel(job);
  const salary = formatSalary(job.salary);
  const featured = isFeaturedJob(job);

  useEffect(() => {
    if (!expanded || viewed.current) return;
    viewed.current = true;
    void api(`/v1/jobs/${job.id}/view`, { method: 'POST', keepalive: true }).catch(() => undefined);
  }, [expanded, job.id]);

  return (
    <article
      data-testid="job-row"
      className={cn(
        'group relative border-b border-slate-200 bg-white transition-colors last:border-b-0 hover:bg-slate-50',
        featured && 'border-l-2 border-l-amber-400 bg-amber-50/40 hover:bg-amber-50/60',
      )}
    >
      <div className="flex items-start gap-3 px-3 py-3 md:items-center md:px-4">
        <span
          aria-hidden="true"
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg text-sm font-semibold',
            avatarTone(job.company.name),
          )}
        >
          {job.company.logo_url ? (
            <img src={job.company.logo_url} alt="" className="h-full w-full object-cover" />
          ) : (
            initials(job.company.name)
          )}
        </span>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={panelId}
            aria-label={`${job.title} at ${job.company.name}`}
            onClick={onToggle}
            className="flex w-full items-start gap-2 rounded text-left"
          >
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold text-slate-900">{job.title}</span>
                {featured && <FeaturedBadge />}
              </span>
              <span className="block truncate text-xs text-slate-600">{job.company.name}</span>
              <span className="mt-1 block">
                <JobMeta job={job} salary={salary} />
              </span>
            </span>
            <ChevronDown
              className={cn(
                'mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-transform',
                expanded && 'rotate-180',
              )}
              aria-hidden="true"
            />
          </button>

          <TagPills
            tags={job.tags}
            activeTags={activeTags}
            onTagClick={onTagClick}
            className="mt-1.5 md:hidden"
          />
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1 md:flex-row md:items-center md:gap-3">
          <TagPills
            tags={job.tags}
            activeTags={activeTags}
            onTagClick={onTagClick}
            className="hidden max-w-[240px] justify-end md:flex"
          />
          {date && (
            <time
              dateTime={date.iso}
              title={formatDateTime(date.iso)}
              className="whitespace-nowrap text-xs text-slate-500"
            >
              {date.prefix}
              {formatRelativeDate(date.iso)}
            </time>
          )}
          <div className="flex items-center gap-1 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
            {onToggleSave && (
              <button
                type="button"
                aria-label={saved ? `Unsave ${job.title}` : `Save ${job.title}`}
                aria-pressed={Boolean(saved)}
                onClick={onToggleSave}
                className={cn(
                  'rounded-lg p-1.5 hover:bg-slate-100',
                  saved ? 'text-emerald-700' : 'text-slate-500',
                )}
              >
                <Bookmark
                  className="h-4 w-4"
                  fill={saved ? 'currentColor' : 'none'}
                  aria-hidden="true"
                />
              </button>
            )}
            <ApplyAction job={job} />
          </div>
        </div>
      </div>

      {expanded && (
        <div
          id={panelId}
          className="border-t border-slate-100 bg-slate-50/60 px-4 py-4 md:pl-[68px]"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-sm font-semibold text-slate-800">{job.company.name}</span>
            <JobMeta job={job} salary={salary} />
          </div>
          <p className="mt-3 whitespace-pre-line text-sm text-slate-700">{job.description}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Link
              to={`/jobs/${job.id}`}
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 no-underline hover:bg-slate-50"
            >
              Open job page
            </Link>
            <ApplyAction job={job} />
          </div>
        </div>
      )}
    </article>
  );
}
