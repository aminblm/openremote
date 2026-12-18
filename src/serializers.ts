import type { Clock } from './clock.js';

type Row = Record<string, any>;

export function iso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function serializeUser(row: Row) {
  return {
    id: row.id as string,
    email: row.email as string,
    is_admin: Boolean(row.is_admin),
    email_verified: row.verified_at !== null && row.verified_at !== undefined,
    created_at: iso(row.created_at)!,
  };
}

export function serializeAdminUser(row: Row) {
  return {
    id: row.id as string,
    email: row.email as string,
    is_admin: Boolean(row.is_admin),
    suspended: row.suspended_at !== null && row.suspended_at !== undefined,
    created_at: iso(row.created_at)!,
  };
}

export function serializeCompany(row: Row) {
  return {
    id: row.id as string,
    name: row.name as string,
    website: (row.website as string | null) ?? null,
    logo_url: (row.logo_url as string | null) ?? null,
    created_at: iso(row.created_at)!,
    updated_at: iso(row.updated_at)!,
  };
}

export function serializeCompanyDirectoryEntry(row: Row) {
  return {
    ...serializeCompany(row),
    live_job_count: Number(row.live_job_count ?? 0),
  };
}

export function serializeCandidateProfile(row: Row) {
  return {
    display_name: row.display_name as string,
    headline: (row.headline as string | null) ?? null,
    summary: (row.summary as string | null) ?? null,
    skills: (row.skills as string[] | null) ?? [],
    website_url: (row.website_url as string | null) ?? null,
    linkedin_url: (row.linkedin_url as string | null) ?? null,
    github_url: (row.github_url as string | null) ?? null,
    created_at: iso(row.created_at)!,
    updated_at: iso(row.updated_at)!,
  };
}

export interface ProfileSnapshot {
  display_name: string;
  headline: string | null;
  summary: string | null;
  skills: string[];
  website_url: string | null;
  linkedin_url: string | null;
  github_url: string | null;
}

export function serializeApplication(row: Row, now: Date) {
  let profile = row.profile_snapshot as ProfileSnapshot | string;
  if (typeof profile === 'string') profile = JSON.parse(profile) as ProfileSnapshot;
  return {
    id: row.id as string,
    job_id: row.job_id as string,
    job: {
      id: row.job_id as string,
      title: row.job_title as string,
      company_id: row.job_company_id as string,
      company_name: row.job_company_name as string,
      status: effectiveStatus(
        {
          hidden_at: row.job_hidden_at,
          status: row.job_status,
          expires_at: row.job_expires_at,
        },
        now,
      ),
    },
    applicant_user_id: row.applicant_id as string,
    applicant_email: row.applicant_email as string,
    profile,
    cover_letter: (row.cover_letter as string | null) ?? null,
    status: row.status as 'submitted' | 'withdrawn' | 'rejected' | 'hired',
    created_at: iso(row.created_at)!,
    updated_at: iso(row.updated_at)!,
  };
}

export function serializeMembership(row: Row) {
  return {
    user_id: row.user_id as string,
    email: row.email as string,
    role: row.role as 'owner' | 'member',
    created_at: iso(row.created_at)!,
  };
}

export type EffectiveStatus = 'draft' | 'published' | 'expired' | 'closed' | 'hidden';

export function effectiveStatus(row: Row, now: Date): EffectiveStatus {
  if (row.hidden_at !== null && row.hidden_at !== undefined) return 'hidden';
  if (row.status === 'published' && row.expires_at) {
    const expires = row.expires_at instanceof Date ? row.expires_at : new Date(row.expires_at);
    if (expires.getTime() <= now.getTime()) return 'expired';
  }
  return row.status as EffectiveStatus;
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  return Number(value);
}

export function isLiveJob(row: Row, now: Date): boolean {
  if (row.hidden_at !== null && row.hidden_at !== undefined) return false;
  if (row.status !== 'published') return false;
  if (row.company_suspended) return false;
  if (!row.expires_at) return false;
  const expires = row.expires_at instanceof Date ? row.expires_at : new Date(row.expires_at);
  return expires.getTime() > now.getTime();
}

export function isFeaturedWindowOpen(row: Row, now: Date): boolean {
  if (!row.featured_until) return false;
  const until = row.featured_until instanceof Date ? row.featured_until : new Date(row.featured_until);
  return until.getTime() > now.getTime();
}

export function serializeJob(row: Row, now: Date) {
  const hasSalary =
    (row.salary_min !== null && row.salary_min !== undefined) ||
    (row.salary_max !== null && row.salary_max !== undefined);
  return {
    id: row.id as string,
    company_id: row.company_id as string,
    company: {
      id: row.company_id as string,
      name: (row.company_name ?? row.name) as string,
      website: ((row.company_website ?? row.website) as string | null) ?? null,
      logo_url: ((row.company_logo_url ?? row.logo_url) as string | null) ?? null,
    },
    title: row.title as string,
    description: row.description as string,
    remote_type: row.remote_type as 'fully_remote' | 'hybrid',
    employment_type: row.employment_type as 'full_time' | 'part_time' | 'contract',
    apply_url: (row.apply_url as string | null) ?? null,
    apply_email: (row.apply_email as string | null) ?? null,
    location_restriction: row.location_restriction as string,
    salary: hasSalary
      ? {
          min: numberOrNull(row.salary_min),
          max: numberOrNull(row.salary_max),
          currency: row.salary_currency as string,
          period: (row.salary_period ?? 'year') as 'year' | 'month' | 'hour',
        }
      : null,
    seniority: (row.seniority as string | null) ?? null,
    tags: (row.tags as string[] | null) ?? [],
    status: effectiveStatus(row, now),
    accepts_applications: Boolean(row.accepts_applications),
    featured: isLiveJob(row, now) && isFeaturedWindowOpen(row, now),
    featured_until: iso(row.featured_until),
    expires_at: iso(row.expires_at),
    published_at: iso(row.published_at),
    created_at: iso(row.created_at)!,
    updated_at: iso(row.updated_at)!,
  };
}

export function serializeReport(row: Row) {
  const reporter =
    row.reporter_id === null || row.reporter_id === undefined
      ? null
      : {
          id: row.reporter_id as string,
          email: row.reporter_deleted_at ? null : (row.reporter_email as string),
        };
  return {
    id: row.id as string,
    job_id: row.job_id as string,
    job: {
      id: row.job_id as string,
      title: row.job_title as string,
      company_id: row.job_company_id as string,
      company_name: row.job_company_name as string,
      hidden: row.job_hidden_at !== null && row.job_hidden_at !== undefined,
    },
    reporter,
    reason: row.reason as 'spam' | 'fraud' | 'offensive' | 'misleading' | 'other',
    comment: (row.comment as string | null) ?? null,
    status: row.status as 'open' | 'resolved' | 'dismissed',
    created_at: iso(row.created_at)!,
    resolved_at: iso(row.resolved_at),
  };
}

export function jobNow(clock: Clock): Date {
  return clock();
}
