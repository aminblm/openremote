import type { ApplicationStatus, EmploymentType, Job, JobStatus, RemoteType, Salary } from '../api/types';

function compactAmount(value: number): string {
  const round = (amount: number, digits: number) => Math.round(amount * 10 ** digits) / 10 ** digits;
  if (Math.abs(value) < 1000) return String(round(value, 2));
  return `${round(value / 1000, 1)}k`;
}

export function formatSalary(salary: Salary | null): string | null {
  if (!salary) return null;
  const { min, max, currency, period } = salary;
  const suffix = period === 'year' ? '/yr' : period === 'month' ? '/mo' : '/hr';
  if (min !== null && max !== null) {
    return `${compactAmount(min)} – ${compactAmount(max)} ${currency}${suffix}`;
  }
  if (min !== null) return `From ${compactAmount(min)} ${currency}${suffix}`;
  if (max !== null) return `Up to ${compactAmount(max)} ${currency}${suffix}`;
  return null;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatRelativeDate(value: string | null | undefined, now: Date = new Date()): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const diff = now.getTime() - date.getTime();
  const future = diff < 0;
  const abs = Math.abs(diff);
  if (abs < 60_000) return 'just now';
  const minutes = Math.floor(abs / 60_000);
  if (minutes < 60) return future ? `in ${minutes}m` : `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return future ? `in ${hours}h` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return future ? `in ${days}d` : `${days}d ago`;
  const weeks = Math.floor(days / 7);
  return future ? `in ${weeks}w` : `${weeks}w ago`;
}

export function isFeaturedJob(job: Pick<Job, 'featured' | 'status'>): boolean {
  return job.featured && job.status === 'published';
}

export function jobDateLabel(
  job: Pick<Job, 'status' | 'published_at' | 'expires_at'>,
): { iso: string; prefix: string } | null {
  if (job.status === 'published' && job.published_at) return { iso: job.published_at, prefix: '' };
  if (job.expires_at) return { iso: job.expires_at, prefix: 'Expires ' };
  return null;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function remoteTypeLabel(value: RemoteType): string {
  return value === 'fully_remote' ? 'Fully remote' : 'Hybrid';
}

export function employmentTypeLabel(value: EmploymentType): string {
  return value === 'full_time' ? 'Full-time' : value === 'part_time' ? 'Part-time' : 'Contract';
}

export const JOB_STATUS_TONE: Record<JobStatus, 'green' | 'slate' | 'amber' | 'rose' | 'sky'> = {
  published: 'green',
  draft: 'slate',
  expired: 'amber',
  closed: 'slate',
  hidden: 'rose',
};

export function jobStatusLabel(status: JobStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export const APPLICATION_STATUS_TONE: Record<ApplicationStatus, 'green' | 'amber' | 'rose' | 'sky'> = {
  submitted: 'sky',
  withdrawn: 'amber',
  rejected: 'rose',
  hired: 'green',
};

export function applicationStatusLabel(status: ApplicationStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
}

export function websiteHost(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string') return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  return value;
}
