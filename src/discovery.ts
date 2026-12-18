import { unprocessable, type FieldError } from './errors.js';
import { SUSPENDED_COMPANY_FILTER } from './helpers.js';
import { EMPLOYMENT_TYPES, REMOTE_TYPES } from './jobs.js';

function singleString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

function allStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  return [];
}

export interface DiscoveryParams {
  q?: string;
  remoteType?: string;
  employmentType?: string;
  tags: string[];
  minSalary?: number;
  locationRestriction?: string;
  sort: 'newest' | 'relevance';
  limit: number;
  offset: number;
}

export function parseDiscoveryQuery(
  query: Record<string, unknown>,
  opts: { defaultLimit: number },
): DiscoveryParams {
  const errors: FieldError[] = [];

  const q = singleString(query.q)?.trim();
  const qFilter = q && q.length > 0 ? q : undefined;

  const remoteType = singleString(query.remote_type);
  if (remoteType !== undefined && !REMOTE_TYPES.includes(remoteType as (typeof REMOTE_TYPES)[number])) {
    errors.push({ path: 'remote_type', message: `must be one of: ${REMOTE_TYPES.join(', ')}` });
  }
  const employmentType = singleString(query.employment_type);
  if (
    employmentType !== undefined &&
    !EMPLOYMENT_TYPES.includes(employmentType as (typeof EMPLOYMENT_TYPES)[number])
  ) {
    errors.push({ path: 'employment_type', message: `must be one of: ${EMPLOYMENT_TYPES.join(', ')}` });
  }

  let limit = opts.defaultLimit;
  const limitRaw = singleString(query.limit);
  if (limitRaw !== undefined) {
    if (!/^\d+$/.test(limitRaw) || Number(limitRaw) < 1 || Number(limitRaw) > 100) {
      errors.push({ path: 'limit', message: 'must be an integer between 1 and 100' });
    } else {
      limit = Number(limitRaw);
    }
  }
  let offset = 0;
  const offsetRaw = singleString(query.offset);
  if (offsetRaw !== undefined) {
    if (!/^\d+$/.test(offsetRaw) || Number(offsetRaw) > 1_000_000) {
      errors.push({ path: 'offset', message: 'must be a non-negative integer' });
    } else {
      offset = Number(offsetRaw);
    }
  }

  const sortRaw = singleString(query.sort);
  let sort: 'newest' | 'relevance' = 'newest';
  if (sortRaw !== undefined) {
    if (sortRaw !== 'newest' && sortRaw !== 'relevance') {
      errors.push({ path: 'sort', message: 'must be one of: newest, relevance' });
    } else {
      sort = sortRaw;
    }
  }
  if (sort === 'relevance' && !qFilter) {
    errors.push({ path: 'sort', message: 'relevance requires a q search term' });
  }

  let minSalary: number | undefined;
  const minSalaryRaw = singleString(query.min_salary);
  if (minSalaryRaw !== undefined) {
    const parsed = Number(minSalaryRaw);
    if (minSalaryRaw.trim() === '' || !Number.isFinite(parsed) || parsed < 0) {
      errors.push({ path: 'min_salary', message: 'must be a non-negative number' });
    } else {
      minSalary = parsed;
    }
  }

  const locationRestriction = singleString(query.location_restriction)?.trim() || undefined;
  const rawTags = allStrings(query.tags)
    .flatMap((value) => value.split(','))
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value.length > 0);
  const tags = [...new Set(rawTags)];

  if (errors.length > 0) throw unprocessable(errors);

  return {
    q: qFilter,
    remoteType,
    employmentType,
    tags,
    minSalary,
    locationRestriction,
    sort,
    limit,
    offset,
  };
}

export interface DiscoverySql {
  where: string;
  params: unknown[];
  add: (value: unknown) => string;
  orderBy: string;
}

export function buildDiscoverySql(params: DiscoveryParams, now: Date): DiscoverySql {
  const conditions: string[] = [
    'j.hidden_at IS NULL',
    `j.status = 'published'`,
    'j.expires_at > $1',
    SUSPENDED_COMPANY_FILTER,
  ];
  const values: unknown[] = [now];
  const add = (value: unknown): string => {
    values.push(value);
    return `$${values.length}`;
  };

  let qParam: string | undefined;
  if (params.q) {
    qParam = add(params.q);
    conditions.push(`j.search_vector @@ websearch_to_tsquery('english', ${qParam})`);
  }
  if (params.remoteType) conditions.push(`j.remote_type = ${add(params.remoteType)}`);
  if (params.employmentType) conditions.push(`j.employment_type = ${add(params.employmentType)}`);
  if (params.tags.length > 0) conditions.push(`j.tags @> ${add(params.tags)}::text[]`);
  if (params.minSalary !== undefined) {
    conditions.push(`COALESCE(j.salary_max, j.salary_min) >= ${add(params.minSalary)}`);
  }
  if (params.locationRestriction) {
    conditions.push(`lower(j.location_restriction) = lower(${add(params.locationRestriction)})`);
  }

  let orderBy =
    '(j.featured_until IS NOT NULL AND j.featured_until > $1) DESC, j.published_at DESC NULLS LAST, j.created_at DESC, j.id DESC';
  if (params.sort === 'relevance' && params.q && qParam) {
    orderBy = `ts_rank(j.search_vector, websearch_to_tsquery('english', ${qParam})) DESC, j.published_at DESC NULLS LAST, j.id DESC`;
  }

  return { where: conditions.join(' AND '), params: values, add, orderBy };
}
