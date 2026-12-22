import type { EmploymentType, SalaryPeriod, SalaryValues } from './jobs.js';
import { isRecord } from './validation.js';

const POPULATE_WINDOW_MS = 30 * 86_400_000;
const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 20_000;
const MAX_COMPANY_NAME_LENGTH = 120;
const MAX_LOCATION_LENGTH = 120;
const MAX_URL_LENGTH = 2048;
const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 40;

export interface PopulateJob {
  sourceUrl: string;
  title: string;
  description: string;
  companyName: string;
  companyWebsite: string | null;
  companyLogoUrl: string | null;
  employmentType: EmploymentType;
  locationRestriction: string;
  salary: SalaryValues | null;
  tags: string[];
  publishedAt: Date;
}

export interface ParsedPopulateFeed {
  fetched: number;
  jobs: PopulateJob[];
}

export class PopulateSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PopulateSourceError';
  }
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
};

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const codePoint = Number.parseInt(hex, 16);
      return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : '';
    })
    .replace(/&#(\d+);/g, (_match, decimal: string) => {
      const codePoint = Number.parseInt(decimal, 10);
      return Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : '';
    })
    .replace(/&([a-z]+);/gi, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
}

export function htmlToText(html: string): string {
  let text = html.replace(/<!--[\s\S]*?-->/g, ' ');
  text = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(?:p|div|li|ul|ol|h[1-6]|tr|section|article|blockquote|pre)>/gi, '\n');
  text = text.replace(/<[^>]+>/g, ' ');
  text = decodeEntities(text);
  text = text.replace(/\r\n?/g, '\n');
  text = text.replace(/[ \t\f\v]+/g, ' ');
  text = text.replace(/ *\n */g, '\n');
  text = text.replace(/\n{3,}/g, '\n\n');
  return text.trim();
}

function cleanString(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) return null;
  return trimmed;
}

function cleanHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  } catch {
    return null;
  }
  return trimmed;
}

function parseSourceDate(value: unknown): Date | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    const parsed = new Date(value > 1e12 ? value : value * 1000);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (/^\d{10,13}$/.test(trimmed)) {
    const numeric = Number(trimmed);
    const parsed = new Date(trimmed.length === 13 ? numeric : numeric * 1000);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const iso = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : trimmed;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function mapEmploymentType(value: unknown): EmploymentType {
  if (typeof value !== 'string') return 'full_time';
  const key = value.trim().toLowerCase().replace(/[^a-z]+/g, '_');
  if (key.includes('part') && key.includes('time')) return 'part_time';
  if (
    key.includes('contract') ||
    key.includes('freelanc') ||
    key.includes('temporary') ||
    key.includes('intern')
  ) {
    return 'contract';
  }
  return 'full_time';
}

function normalizeTags(value: unknown): string[] {
  const items = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : [];
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const tag = item.trim().toLowerCase();
    if (tag.length === 0 || tag.length > MAX_TAG_LENGTH || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= MAX_TAGS) break;
  }
  return tags;
}

const CURRENCY_CODES = new Set([
  'USD',
  'EUR',
  'GBP',
  'CAD',
  'AUD',
  'CHF',
  'JPY',
  'INR',
  'SGD',
  'NZD',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'BRL',
]);

function salaryCurrency(value: string): string | null {
  const code = /\b([A-Za-z]{3})\b/g;
  let match: RegExpExecArray | null;
  while ((match = code.exec(value)) !== null) {
    const upper = match[1].toUpperCase();
    if (CURRENCY_CODES.has(upper)) return upper;
  }
  if (value.includes('$')) return 'USD';
  if (value.includes('€')) return 'EUR';
  if (value.includes('£')) return 'GBP';
  if (value.includes('¥')) return 'JPY';
  if (value.includes('₹')) return 'INR';
  return null;
}

function parseAmount(digits: string, suffix: string | undefined): number | null {
  let normalized: string;
  const comma = digits.lastIndexOf(',');
  const hasDot = digits.includes('.');
  if (comma !== -1 && !hasDot && suffix !== undefined) {
    const after = digits.slice(comma + 1);
    normalized =
      /^\d{1,2}$/.test(after)
        ? `${digits.slice(0, comma).replace(/,/g, '')}.${after}`
        : digits.replace(/,/g, '');
  } else {
    normalized = digits.replace(/,/g, '');
  }
  let amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const unit = suffix?.toLowerCase();
  if (unit === 'k') amount *= 1_000;
  else if (unit === 'm') amount *= 1_000_000;
  return Math.round(amount * 100) / 100;
}

export function parseSalaryString(raw: unknown): SalaryValues | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (text.length === 0) return null;
  const currency = salaryCurrency(text);
  if (!currency) return null;

  let period: SalaryPeriod = 'year';
  if (/(?:\/|per\s*)\s*(?:hour|hr)\b|\bhourly\b/i.test(text)) period = 'hour';
  else if (/(?:\/|per\s*)\s*month\b|\bmonthly\b/i.test(text)) period = 'month';
  else if (/(?:\/|per\s*)\s*(?:year|yr)\b|\bannually?\b/i.test(text)) period = 'year';

  const values: number[] = [];
  const amountPattern = /(\d[\d,]*(?:\.\d+)?)\s*([kKmM])?/g;
  let match: RegExpExecArray | null;
  while ((match = amountPattern.exec(text)) !== null) {
    const amount = parseAmount(match[1], match[2]);
    if (amount !== null) values.push(amount);
  }
  if (values.length === 0 || values.length > 2) return null;
  const min = values.length === 1 ? values[0] : Math.min(values[0], values[1]);
  const max = values.length === 1 ? values[0] : Math.max(values[0], values[1]);
  if (max <= 0) return null;
  return { min, max, currency, period };
}

function mapSalaryPeriod(value: unknown): SalaryPeriod {
  if (typeof value !== 'string') return 'year';
  const text = value.toLowerCase();
  if (text.includes('hour')) return 'hour';
  if (text.includes('month')) return 'month';
  return 'year';
}

function toAmount(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100) / 100;
}

function salaryValues(
  min: unknown,
  max: unknown,
  currency: unknown,
  period: unknown,
): SalaryValues | null {
  const code = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(code)) return null;
  const low = toAmount(min);
  const high = toAmount(max);
  if (low === null && high === null) return null;
  return { min: low, max: high, currency: code, period: mapSalaryPeriod(period) };
}

function salaryFromRange(value: unknown): SalaryValues | null {
  if (!isRecord(value)) return null;
  return salaryValues(value.min, value.max, value.currency, value.interval);
}

function isRemoteText(...values: unknown[]): boolean {
  const text = values
    .filter((value): value is string => typeof value === 'string')
    .join(' ')
    .toLowerCase();
  return /remote|anywhere|worldwide|home ?office|distributed/.test(text);
}

const STRONG_SOFTWARE_TERMS =
  /(software|developer|devops|data engineer|data scien|machine learning|\bml\b|\bai\b|backend|back-end|frontend|front-end|full[\s-]?stack|platform|security|cloud|architect|programmer|\bqa\b|quality assurance|mobile|\bios\b|android|infrastructure|database|site reliability|\bsre\b)/i;
const SOFTWARE_DOMAIN_PREFIX =
  /^(engineering|technology|it\b|information technology|programming|cybersecurity|sysadmin|devops|software|data\b)/i;

function categoryMatches(category: string): boolean {
  const trimmed = category.trim();
  if (trimmed.length === 0) return false;
  return STRONG_SOFTWARE_TERMS.test(trimmed) || SOFTWARE_DOMAIN_PREFIX.test(trimmed);
}

function isSoftwareRole(parts: unknown[]): boolean {
  const categories = parts
    .filter((part): part is string => typeof part === 'string')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (categories.length === 0) return true;
  return categories.some(categoryMatches);
}

interface RawSourceJob {
  sourceUrl?: unknown;
  title?: unknown;
  description?: unknown;
  companyName?: unknown;
  companyWebsite?: unknown;
  companyLogoUrl?: unknown;
  employmentType?: unknown;
  locationRestriction?: unknown;
  salary?: SalaryValues | null;
  tags?: unknown;
  publishedAt?: unknown;
  categories?: unknown[];
  remote?: boolean;
}

interface SourceAdapter {
  name: string;
  detect(payload: unknown): boolean;
  parse(payload: unknown, sourceUrl: string): RawSourceJob[];
}

function toPopulateJob(raw: RawSourceJob, now: Date): PopulateJob | null {
  if (raw.remote === false) return null;
  if (!isSoftwareRole([raw.title, ...(raw.categories ?? [])])) return null;

  const sourceUrl = cleanHttpUrl(raw.sourceUrl);
  if (!sourceUrl) return null;
  const title = cleanString(raw.title, MAX_TITLE_LENGTH);
  if (!title) return null;
  const companyName = cleanString(raw.companyName, MAX_COMPANY_NAME_LENGTH);
  if (!companyName) return null;

  const rawDescription = typeof raw.description === 'string' ? raw.description : '';
  const plain = htmlToText(rawDescription);
  if (plain.length === 0) return null;
  const description =
    plain.length > MAX_DESCRIPTION_LENGTH
      ? plain.slice(0, MAX_DESCRIPTION_LENGTH).trim()
      : plain;
  if (description.length === 0) return null;

  const publishedAt = parseSourceDate(raw.publishedAt);
  if (!publishedAt) return null;
  const publishedMs = publishedAt.getTime();
  const nowMs = now.getTime();
  if (publishedMs < nowMs - POPULATE_WINDOW_MS || publishedMs > nowMs) return null;

  const rawLocation =
    typeof raw.locationRestriction === 'string' ? raw.locationRestriction.trim() : '';
  const locationRestriction =
    (rawLocation || 'worldwide').slice(0, MAX_LOCATION_LENGTH).trim() || 'worldwide';

  return {
    sourceUrl,
    title,
    description,
    companyName,
    companyWebsite: cleanHttpUrl(raw.companyWebsite),
    companyLogoUrl: cleanHttpUrl(raw.companyLogoUrl),
    employmentType: mapEmploymentType(raw.employmentType),
    locationRestriction,
    salary: raw.salary ?? null,
    tags: normalizeTags(raw.tags),
    publishedAt,
  };
}

export function comparePopulateJobs(a: PopulateJob, b: PopulateJob): number {
  const byDate = b.publishedAt.getTime() - a.publishedAt.getTime();
  return byDate !== 0 ? byDate : a.sourceUrl.localeCompare(b.sourceUrl);
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stringList(value: unknown): string[] {
  return asArray(value).filter((item): item is string => typeof item === 'string');
}

function joinParts(...values: unknown[]): string {
  return values
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .join(', ');
}

function humanizeSlug(slug: string): string {
  let decoded = slug;
  try {
    decoded = decodeURIComponent(slug);
  } catch {
    decoded = slug;
  }
  const words = decoded.replace(/[-_]+/g, ' ').trim();
  if (words.length === 0) return 'Unknown';
  return words.replace(/\b\w/g, (char) => char.toUpperCase());
}

function companyFromUrl(sourceUrl: string): string {
  try {
    const url = new URL(sourceUrl);
    const segments = url.pathname.split('/').filter(Boolean);
    for (const marker of ['postings', 'job-board', 'boards', 'accounts']) {
      const index = segments.indexOf(marker);
      if (index !== -1 && segments[index + 1]) return humanizeSlug(segments[index + 1]);
    }
    const host = url.hostname.replace(/^www\./, '').split('.')[0];
    return humanizeSlug(host);
  } catch {
    return 'Unknown';
  }
}

// ------------------------------------------------------------------ adapters

function remotiveAdapter(): SourceAdapter {
  return {
    name: 'remotive',
    detect: (payload) => {
      const first = firstJobItem(payload);
      return (
        isRecord(payload) &&
        Array.isArray(payload.jobs) &&
        first !== null &&
        ('publication_date' in first || 'company_name' in first)
      );
    },
    parse: (payload) =>
      asArray(asRecord(payload).jobs)
        .filter(isRecord)
        .map((job) => ({
          sourceUrl: job.url,
          title: job.title,
          description: job.description,
          companyName: job.company_name,
          companyWebsite: job.company_url ?? job.company_website,
          companyLogoUrl: job.company_logo ?? job.company_logo_url,
          employmentType: job.job_type,
          locationRestriction: job.candidate_required_location,
          salary: parseSalaryString(job.salary),
          tags: job.tags,
          publishedAt: job.publication_date,
          categories: [job.category],
          remote: true,
        })),
  };
}

function leverAdapter(): SourceAdapter {
  return {
    name: 'lever',
    detect: (payload) =>
      Array.isArray(payload) &&
      payload.some((item) => isRecord(item) && item.hostedUrl !== undefined && isRecord(item.categories)),
    parse: (payload, sourceUrl) =>
      asArray(payload)
        .filter(isRecord)
        .map((job) => {
          const categories = asRecord(job.categories);
          const lists = asArray(job.lists)
            .filter(isRecord)
            .map((list) => `${list.text ? `<h3>${String(list.text)}</h3>` : ''}${typeof list.content === 'string' ? list.content : ''}`)
            .join('\n');
          const description = [job.description, lists, job.additional]
            .filter((part): part is string => typeof part === 'string' && part.length > 0)
            .join('\n');
          const location = joinParts(
            categories.location,
            ...stringList(categories.allLocations).filter(
              (candidate) => candidate !== categories.location,
            ),
          );
          return {
            sourceUrl: job.hostedUrl ?? job.applyUrl,
            title: job.text,
            description,
            companyName: companyFromUrl(sourceUrl),
            employmentType: categories.commitment,
            locationRestriction: location,
            salary: salaryFromRange(job.salaryRange),
            tags: [categories.department, categories.team],
            publishedAt: job.createdAt,
            categories: [categories.department, categories.team],
            remote:
              String(job.workplaceType ?? '').toLowerCase() === 'remote' || isRemoteText(location),
          };
        }),
  };
}

function greenhouseAdapter(): SourceAdapter {
  return {
    name: 'greenhouse',
    detect: (payload) => {
      const first = firstJobItem(payload);
      return (
        isRecord(payload) &&
        Array.isArray(payload.jobs) &&
        first !== null &&
        ('absolute_url' in first || 'updated_at' in first)
      );
    },
    parse: (payload, sourceUrl) =>
      asArray(asRecord(payload).jobs)
        .filter(isRecord)
        .map((job) => {
          const departments = asArray(job.departments)
            .filter(isRecord)
            .map((department) => department.name)
            .filter((name): name is string => typeof name === 'string');
          const locationName = isRecord(job.location) ? job.location.name : undefined;
          const metadataValues = asArray(job.metadata)
            .filter(isRecord)
            .map((entry) => entry.value);
          const content = typeof job.content === 'string' ? decodeEntities(job.content) : '';
          return {
            sourceUrl: job.absolute_url,
            title: job.title,
            description: content,
            companyName: job.company_name || companyFromUrl(sourceUrl),
            employmentType: undefined,
            locationRestriction: locationName,
            salary: null,
            tags: departments,
            publishedAt: job.first_published ?? job.updated_at,
            categories: departments,
            remote: isRemoteText(locationName, ...metadataValues),
          };
        }),
  };
}

function ashbyAdapter(): SourceAdapter {
  return {
    name: 'ashby',
    detect: (payload) => {
      const first = firstJobItem(payload);
      return (
        isRecord(payload) &&
        Array.isArray(payload.jobs) &&
        first !== null &&
        ('jobUrl' in first || 'publishedAt' in first) &&
        ('descriptionHtml' in first || 'isRemote' in first || 'workplaceType' in first)
      );
    },
    parse: (payload, sourceUrl) =>
      asArray(asRecord(payload).jobs)
        .filter(isRecord)
        .map((job) => {
          const secondary = asArray(job.secondaryLocations)
            .filter(isRecord)
            .map((location) => location.location)
            .filter((location): location is string => typeof location === 'string');
          const location = joinParts(job.location, ...secondary);
          const workplace = String(job.workplaceType ?? '').toLowerCase();
          const remote =
            workplace === 'remote' ||
            (workplace !== 'onsite' && workplace !== 'hybrid' && job.isRemote === true) ||
            isRemoteText(location);
          return {
            sourceUrl: job.jobUrl ?? job.applyUrl,
            title: job.title,
            description: typeof job.descriptionHtml === 'string' ? job.descriptionHtml : job.descriptionPlain,
            companyName: companyFromUrl(sourceUrl),
            employmentType: job.employmentType,
            locationRestriction: location,
            salary: null,
            tags: [job.department, job.team],
            publishedAt: job.publishedAt,
            categories: [job.department, job.team],
            remote,
          };
        }),
  };
}

function himalayasAdapter(): SourceAdapter {
  return {
    name: 'himalayas',
    detect: (payload) => {
      const first = firstJobItem(payload);
      return (
        isRecord(payload) &&
        Array.isArray(payload.jobs) &&
        first !== null &&
        'pubDate' in first &&
        ('applicationLink' in first || 'companyName' in first)
      );
    },
    parse: (payload) =>
      asArray(asRecord(payload).jobs)
        .filter(isRecord)
        .map((job) => ({
          sourceUrl: job.applicationLink ?? job.guid,
          title: job.title,
          description: job.description,
          companyName: job.companyName,
          companyLogoUrl: job.companyLogo,
          employmentType: job.employmentType,
          locationRestriction: joinParts(...stringList(job.locationRestrictions)),
          salary: salaryValues(job.minSalary, job.maxSalary, job.currency, job.salaryPeriod),
          tags: [...stringList(job.categories), ...stringList(job.parentCategories)],
          publishedAt: job.pubDate,
          categories: [...stringList(job.parentCategories), ...stringList(job.categories)],
          remote: true,
        })),
  };
}

function remoteOkAdapter(): SourceAdapter {
  return {
    name: 'remoteok',
    detect: (payload) =>
      Array.isArray(payload) &&
      payload.some((item) => isRecord(item) && typeof item.position === 'string'),
    parse: (payload) =>
      asArray(payload)
        .filter((item): item is Record<string, unknown> => isRecord(item) && typeof item.position === 'string')
        .map((job) => ({
          sourceUrl: job.url ?? job.apply_url,
          title: job.position,
          description: job.description,
          companyName: job.company,
          companyLogoUrl: job.company_logo ?? job.logo,
          employmentType: undefined,
          locationRestriction: job.location,
          salary: null,
          tags: job.tags,
          publishedAt: job.date ?? job.epoch,
          categories: stringList(job.tags),
          remote: true,
        })),
  };
}

function jobicyAdapter(): SourceAdapter {
  return {
    name: 'jobicy',
    detect: (payload) => {
      const first = firstJobItem(payload);
      return isRecord(payload) && Array.isArray(payload.jobs) && first !== null && 'jobTitle' in first;
    },
    parse: (payload) =>
      asArray(asRecord(payload).jobs)
        .filter(isRecord)
        .map((job) => {
          const jobTypes = stringList(job.jobType);
          const industries = stringList(job.jobIndustry);
          return {
            sourceUrl: job.url,
            title: job.jobTitle,
            description: job.jobDescription,
            companyName: job.companyName,
            companyLogoUrl: job.companyLogo,
            employmentType: jobTypes[0],
            locationRestriction: job.jobGeo,
            salary: salaryValues(job.salaryMin, job.salaryMax, job.salaryCurrency, job.salaryPeriod),
            tags: [...industries, ...stringList(job.jobTypeSlugs)],
            publishedAt: job.pubDate,
            categories: industries,
            remote: true,
          };
        }),
  };
}

function arbeitnowAdapter(): SourceAdapter {
  return {
    name: 'arbeitnow',
    detect: (payload) =>
      isRecord(payload) &&
      Array.isArray(payload.data) &&
      payload.data.some((item) => isRecord(item) && 'created_at' in item),
    parse: (payload) =>
      asArray(asRecord(payload).data)
        .filter(isRecord)
        .map((job) => {
          const tags = stringList(job.tags);
          return {
            sourceUrl: job.url,
            title: job.title,
            description: typeof job.description === 'string' ? decodeEntities(job.description) : '',
            companyName: job.company_name,
            employmentType: stringList(job.job_types)[0],
            locationRestriction: job.location,
            salary: null,
            tags,
            publishedAt: job.created_at,
            categories: tags,
            remote: job.remote === true || isRemoteText(job.location),
          };
        }),
  };
}

function workingNomadsAdapter(): SourceAdapter {
  return {
    name: 'workingnomads',
    detect: (payload) =>
      Array.isArray(payload) &&
      payload.some(
        (item) => isRecord(item) && typeof item.category_name === 'string' && 'pub_date' in item,
      ),
    parse: (payload) =>
      asArray(payload)
        .filter(isRecord)
        .map((job) => ({
          sourceUrl: job.url,
          title: job.title,
          description: job.description,
          companyName: job.company_name,
          employmentType: undefined,
          locationRestriction: job.location,
          salary: null,
          tags: job.tags,
          publishedAt: job.pub_date,
          categories: [job.category_name],
          remote: true,
        })),
  };
}

function workableAdapter(): SourceAdapter {
  return {
    name: 'workable',
    detect: (payload) => {
      const first = firstJobItem(payload);
      return (
        isRecord(payload) &&
        Array.isArray(payload.jobs) &&
        first !== null &&
        typeof first.shortcode === 'string'
      );
    },
    parse: (payload) => {
      const source = asRecord(payload);
      const companyName = typeof source.name === 'string' ? source.name : 'Unknown';
      return asArray(source.jobs)
        .filter(isRecord)
        .map((job) => {
          const location = joinParts(job.city, job.state, job.country);
          const departments = [job.department, job.function];
          return {
            sourceUrl: job.url ?? job.application_url,
            title: job.title,
            description: job.description,
            companyName,
            employmentType: job.employment_type,
            locationRestriction: location,
            salary: null,
            tags: departments,
            publishedAt: job.published_on ?? job.created_at,
            categories: [...departments, job.industry],
            remote: job.telecommuting === true || isRemoteText(location),
          };
        });
    },
  };
}

// ------------------------------------------------------------------ RSS

function parseRssItems(xml: string): Record<string, string>[] {
  const items: Record<string, string>[] = [];
  for (const match of xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const fields: Record<string, string> = {};
    for (const field of match[2].matchAll(/<([a-zA-Z0-9:_-]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)) {
      fields[field[1]] = field[2]
        .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1')
        .trim();
    }
    items.push(fields);
  }
  return items;
}

function parseRssFeed(xml: string): RawSourceJob[] {
  if (!/<(?:rss|feed)\b/i.test(xml)) {
    throw new PopulateSourceError('Job source did not return a recognized feed');
  }
  return parseRssItems(xml).map((fields) => {
    const rawTitle = decodeEntities(fields.title ?? '');
    const separator = rawTitle.indexOf(':');
    const companyName = separator > 0 ? rawTitle.slice(0, separator).trim() : 'Unknown';
    const title = separator > 0 ? rawTitle.slice(separator + 1).trim() : rawTitle;
    const description = fields.description ? htmlToText(decodeEntities(fields.description)) : '';
    return {
      sourceUrl: decodeEntities(fields.guid ?? fields.link ?? ''),
      title,
      description,
      companyName,
      employmentType: fields.type,
      locationRestriction: fields.region || fields.country,
      salary: null,
      tags: fields.skills,
      publishedAt: fields.pubDate,
      categories: [fields.category],
      remote: true,
    };
  });
}

// ------------------------------------------------------------------ dispatch

function jobArray(payload: unknown): unknown[] | null {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return null;
  for (const key of ['jobs', 'data', 'results']) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  return null;
}

function firstJobItem(payload: unknown): Record<string, unknown> | null {
  const items = jobArray(payload);
  if (!items) return null;
  for (const item of items) {
    if (isRecord(item) && Object.keys(item).length > 0) return item;
  }
  return null;
}

function isEmptyPayload(payload: unknown): boolean {
  if (Array.isArray(payload)) return payload.length === 0;
  if (!isRecord(payload)) return false;
  const arrays = ['jobs', 'data', 'results']
    .map((key) => payload[key])
    .filter((value): value is unknown[] => Array.isArray(value));
  return arrays.length > 0 && arrays.every((value) => value.length === 0);
}

const ADAPTERS: SourceAdapter[] = [
  workableAdapter(),
  jobicyAdapter(),
  himalayasAdapter(),
  ashbyAdapter(),
  greenhouseAdapter(),
  remotiveAdapter(),
  arbeitnowAdapter(),
  remoteOkAdapter(),
  workingNomadsAdapter(),
  leverAdapter(),
];

export function parsePopulateSource(sourceUrl: string, body: string, now: Date): ParsedPopulateFeed {
  const trimmed = body.trim();
  if (trimmed.length === 0) throw new PopulateSourceError('Job source returned an empty response');

  let rawJobs: RawSourceJob[];
  if (trimmed.startsWith('<')) {
    rawJobs = parseRssFeed(trimmed);
  } else {
    let payload: unknown;
    try {
      payload = JSON.parse(trimmed);
    } catch {
      throw new PopulateSourceError('Job source did not return valid JSON');
    }
    const adapter = ADAPTERS.find((candidate) => candidate.detect(payload));
    if (!adapter) {
      if (isEmptyPayload(payload)) return { fetched: 0, jobs: [] };
      throw new PopulateSourceError('Job source returned an unrecognized response shape');
    }
    rawJobs = adapter.parse(payload, sourceUrl);
  }

  const fetched = rawJobs.length;
  const jobs = rawJobs
    .map((raw) => toPopulateJob(raw, now))
    .filter((job): job is PopulateJob => job !== null)
    .sort(comparePopulateJobs);
  return { fetched, jobs };
}
