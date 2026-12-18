import type { Fields } from './validation.js';
import { isRecord } from './validation.js';

export const REMOTE_TYPES = ['fully_remote', 'hybrid'] as const;
export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract'] as const;
export const SALARY_PERIODS = ['year', 'month', 'hour'] as const;

export type RemoteType = (typeof REMOTE_TYPES)[number];
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export type SalaryPeriod = (typeof SALARY_PERIODS)[number];

export interface SalaryValues {
  min: number | null;
  max: number | null;
  currency: string;
  period: SalaryPeriod;
}

export interface JobValues {
  title: string;
  description: string;
  remote_type: RemoteType;
  employment_type: EmploymentType;
  apply_url: string | null;
  apply_email: string | null;
  accepts_applications: boolean;
  location_restriction: string;
  salary: SalaryValues | null;
  seniority: string | null;
  tags: string[];
}

const APPLY_TARGET_MESSAGE = 'at least one of accepts_applications, apply_url or apply_email is required';

function parseSalary(f: Fields, value: unknown): SalaryValues | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!isRecord(value)) {
    f.fail('salary', 'must be an object or null');
    return undefined;
  }
  const minRaw = value.min;
  const maxRaw = value.max;
  let min: number | null = null;
  let max: number | null = null;
  if (minRaw !== undefined && minRaw !== null) {
    if (typeof minRaw !== 'number' || !Number.isFinite(minRaw) || minRaw < 0) {
      f.fail('salary.min', 'must be a non-negative number');
    } else {
      min = minRaw;
    }
  }
  if (maxRaw !== undefined && maxRaw !== null) {
    if (typeof maxRaw !== 'number' || !Number.isFinite(maxRaw) || maxRaw < 0) {
      f.fail('salary.max', 'must be a non-negative number');
    } else {
      max = maxRaw;
    }
  }
  if (
    (minRaw === undefined || minRaw === null) &&
    (maxRaw === undefined || maxRaw === null)
  ) {
    f.fail('salary', 'must include at least one of min or max');
  }
  if (min !== null && max !== null && min > max) {
    f.fail('salary', 'min must not exceed max');
  }
  const currencyRaw = value.currency;
  let currency: string | null = null;
  if (typeof currencyRaw !== 'string' || !/^[A-Za-z]{3}$/.test(currencyRaw.trim())) {
    f.fail('salary.currency', 'must be a 3-letter ISO 4217 currency code');
  } else {
    currency = currencyRaw.trim().toUpperCase();
  }
  const periodRaw = value.period;
  let period: SalaryPeriod = 'year';
  if (periodRaw !== undefined && periodRaw !== null) {
    if (typeof periodRaw !== 'string' || !SALARY_PERIODS.includes(periodRaw as SalaryPeriod)) {
      f.fail('salary.period', `must be one of: ${SALARY_PERIODS.join(', ')}`);
    } else {
      period = periodRaw as SalaryPeriod;
    }
  }
  if (!currency) return undefined;
  return { min, max, currency, period };
}

export interface ParsedNewJob {
  values: JobValues;
  status: 'draft' | 'published';
  expires_at: Date | null;
}

export function parseNewJob(f: Fields, now: Date): ParsedNewJob {
  const title = f.string('title', { required: true, max: 200 });
  const description = f.string('description', { required: true, max: 20000 });
  const remoteType = f.enumValue('remote_type', REMOTE_TYPES, { required: true });
  const employmentType = f.enumValue('employment_type', EMPLOYMENT_TYPES, { required: true });
  const applyUrl = f.string('apply_url', { url: true });
  const applyEmail = f.string('apply_email', { email: true, max: 254 })?.toLowerCase();
  const acceptsApplications = f.boolean('accepts_applications') ?? false;
  const locationRestriction = f.string('location_restriction', { max: 120 }) ?? 'worldwide';
  const seniority = f.string('seniority', { max: 80 });
  const tags = f.stringArray('tags') ?? [];
  const status = f.enumValue('status', ['draft', 'published'] as const) ?? 'draft';
  const expiresAt = f.dateTime('expires_at');
  const salary = parseSalary(f, f.has('salary') ? f.raw('salary') : undefined);

  if (expiresAt && expiresAt.getTime() <= now.getTime()) {
    f.fail('expires_at', 'must be in the future');
  }
  if (!acceptsApplications && !applyUrl && !applyEmail) {
    f.fail('apply_url', APPLY_TARGET_MESSAGE);
  }
  f.throwIfErrors();

  return {
    values: {
      title: title!,
      description: description!,
      remote_type: remoteType!,
      employment_type: employmentType!,
      apply_url: applyUrl ?? null,
      apply_email: applyEmail ?? null,
      accepts_applications: acceptsApplications,
      location_restriction: locationRestriction,
      salary: salary ?? null,
      seniority: seniority ?? null,
      tags,
    },
    status: status ?? 'draft',
    expires_at: expiresAt ?? null,
  };
}

export interface JobRowLike {
  title: string;
  description: string;
  remote_type: RemoteType;
  employment_type: EmploymentType;
  apply_url: string | null;
  apply_email: string | null;
  accepts_applications: boolean | null;
  location_restriction: string;
  salary_min: string | number | null;
  salary_max: string | number | null;
  salary_currency: string | null;
  salary_period: SalaryPeriod | null;
  seniority: string | null;
  tags: string[] | null;
}

function numOrNull(v: string | number | null): number | null {
  return v === null || v === undefined ? null : Number(v);
}

export function parseJobUpdate(
  f: Fields,
  existing: JobRowLike,
  now: Date,
): { values: JobValues; expires_at: Date | null | undefined } {
  const next: JobValues = {
    title: existing.title,
    description: existing.description,
    remote_type: existing.remote_type,
    employment_type: existing.employment_type,
    apply_url: existing.apply_url,
    apply_email: existing.apply_email,
    accepts_applications: Boolean(existing.accepts_applications),
    location_restriction: existing.location_restriction,
    salary:
      existing.salary_min === null && existing.salary_max === null
        ? null
        : {
            min: numOrNull(existing.salary_min),
            max: numOrNull(existing.salary_max),
            currency: existing.salary_currency ?? '',
            period: existing.salary_period ?? 'year',
          },
    seniority: existing.seniority,
    tags: existing.tags ?? [],
  };

  let expiresAt: Date | null | undefined = undefined;

  if (f.has('title')) {
    const v = f.string('title', { required: true, max: 200 });
    if (v !== undefined) next.title = v;
  }
  if (f.has('description')) {
    const v = f.string('description', { required: true, max: 20000 });
    if (v !== undefined) next.description = v;
  }
  if (f.has('remote_type')) {
    const v = f.enumValue('remote_type', REMOTE_TYPES, { required: true });
    if (v !== undefined) next.remote_type = v;
  }
  if (f.has('employment_type')) {
    const v = f.enumValue('employment_type', EMPLOYMENT_TYPES, { required: true });
    if (v !== undefined) next.employment_type = v;
  }
  if (f.has('apply_url')) {
    if (f.isNull('apply_url')) next.apply_url = null;
    else {
      const v = f.string('apply_url', { url: true });
      if (v !== undefined) next.apply_url = v;
    }
  }
  if (f.has('apply_email')) {
    if (f.isNull('apply_email')) next.apply_email = null;
    else {
      const v = f.string('apply_email', { email: true, max: 254 });
      if (v !== undefined) next.apply_email = v.toLowerCase();
    }
  }
  if (f.has('accepts_applications')) {
    const v = f.boolean('accepts_applications', { required: true });
    if (v !== undefined) next.accepts_applications = v;
  }
  if (f.has('location_restriction')) {
    const v = f.string('location_restriction', { required: true, max: 120 });
    if (v !== undefined) next.location_restriction = v;
  }
  if (f.has('seniority')) {
    if (f.isNull('seniority')) next.seniority = null;
    else {
      const v = f.string('seniority', { max: 80 });
      if (v !== undefined) next.seniority = v;
    }
  }
  if (f.has('tags')) {
    if (f.isNull('tags')) next.tags = [];
    else {
      const v = f.stringArray('tags');
      if (v !== undefined) next.tags = v;
    }
  }
  if (f.has('salary')) {
    const parsed = parseSalary(f, f.raw('salary'));
    if (parsed !== undefined) next.salary = parsed;
  }
  if (f.has('expires_at')) {
    if (f.isNull('expires_at')) {
      f.fail('expires_at', 'must be an ISO 8601 date-time string in the future');
    } else {
      const v = f.dateTime('expires_at');
      if (v !== undefined) {
        if (v.getTime() <= now.getTime()) f.fail('expires_at', 'must be in the future');
        else expiresAt = v;
      }
    }
  }
  if (f.has('status')) {
    f.fail('status', 'cannot be changed via update; use the publish or close action');
  }
  if (!next.accepts_applications && !next.apply_url && !next.apply_email) {
    f.fail('apply_url', APPLY_TARGET_MESSAGE);
  }
  f.throwIfErrors();
  return { values: next, expires_at: expiresAt };
}
