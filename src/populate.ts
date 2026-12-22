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
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const iso = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : trimmed;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function isSoftwareDevelopmentCategory(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value !== 'string') return false;
  const normalized = value.trim().toLowerCase();
  if (normalized.length === 0) return true;
  return /^software[\s-]*(?:dev|development|engineering|engineer)/.test(normalized);
}

function mapEmploymentType(value: unknown): EmploymentType {
  if (typeof value !== 'string') return 'full_time';
  switch (value.trim().toLowerCase().replace(/[-\s]+/g, '_')) {
    case 'part_time':
      return 'part_time';
    case 'contract':
    case 'contractor':
    case 'freelance':
    case 'freelancer':
      return 'contract';
    default:
      return 'full_time';
  }
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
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

function parsePopulateJob(raw: unknown, nowMs: number): PopulateJob | null {
  if (!isRecord(raw)) return null;
  if (!isSoftwareDevelopmentCategory(raw.category)) return null;

  const sourceUrl = cleanHttpUrl(raw.url);
  if (!sourceUrl) return null;
  const title = cleanString(raw.title, MAX_TITLE_LENGTH);
  if (!title) return null;
  const companyName = cleanString(raw.company_name, MAX_COMPANY_NAME_LENGTH);
  if (!companyName) return null;

  const rawDescription = typeof raw.description === 'string' ? raw.description : '';
  const plain = htmlToText(rawDescription);
  if (plain.length === 0) return null;
  const description =
    plain.length > MAX_DESCRIPTION_LENGTH
      ? plain.slice(0, MAX_DESCRIPTION_LENGTH).trim()
      : plain;
  if (description.length === 0) return null;

  const publishedAt = parseSourceDate(raw.publication_date);
  if (!publishedAt) return null;
  const publishedMs = publishedAt.getTime();
  if (publishedMs < nowMs - POPULATE_WINDOW_MS || publishedMs > nowMs) return null;

  const rawLocation =
    typeof raw.candidate_required_location === 'string'
      ? raw.candidate_required_location.trim()
      : '';
  const locationRestriction = (rawLocation || 'worldwide').slice(0, MAX_LOCATION_LENGTH).trim() || 'worldwide';
  const companyWebsite = cleanHttpUrl(raw.company_url ?? raw.company_website);
  const companyLogoUrl = cleanHttpUrl(raw.company_logo ?? raw.company_logo_url);

  return {
    sourceUrl,
    title,
    description,
    companyName,
    companyWebsite,
    companyLogoUrl,
    employmentType: mapEmploymentType(raw.job_type),
    locationRestriction,
    salary: parseSalaryString(raw.salary),
    tags: normalizeTags(raw.tags),
    publishedAt,
  };
}

export function parsePopulateFeed(payload: unknown, now: Date): ParsedPopulateFeed {
  if (!isRecord(payload) || !Array.isArray(payload.jobs)) {
    throw new PopulateSourceError('Job source response must contain a jobs array');
  }
  const fetched = payload.jobs.length;
  const nowMs = now.getTime();
  const jobs: PopulateJob[] = [];
  for (const item of payload.jobs) {
    const parsed = parsePopulateJob(item, nowMs);
    if (parsed) jobs.push(parsed);
  }
  jobs.sort(comparePopulateJobs);
  return { fetched, jobs };
}

export function comparePopulateJobs(a: PopulateJob, b: PopulateJob): number {
  const byDate = b.publishedAt.getTime() - a.publishedAt.getTime();
  return byDate !== 0 ? byDate : a.sourceUrl.localeCompare(b.sourceUrl);
}
